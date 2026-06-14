-- Migration 0002 — Row-Level Security + private storage buckets (ReelSheel M1).
--
-- Scope (Sub-phase 2): enable RLS on every pipeline table and scope every row to
-- its owning user, create the four private storage buckets, and add storage RLS so
-- only the owning user can read/write objects under their project-scoped paths.
--
-- Ownership model:
--   * projects.owner_user_id holds the user id (auth.users.id) of the single owner.
--   * Child tables (conversation_messages, scenes, frames, clips, reference_assets,
--     reels) have NO direct owner column; they are scoped via their parent
--     projects.owner_user_id using an EXISTS subquery on the project.
--
-- auth.uid() vs FK decision (documented per the sub-phase brief):
--   We reference auth.uid() directly in the policies and DO NOT add a hard foreign
--   key from projects.owner_user_id to auth.users(id). auth.uid() reads the JWT
--   claim ('request.jwt.claims' -> 'sub') at query time and needs no FK to work, so
--   adding one would be extra coupling for no policy benefit. Simpler + correct.
--
-- Storage path convention:
--   Objects are addressed by project-scoped paths: the FIRST folder segment of every
--   object name is the owning project_id, e.g. "<project_id>/kf_01.png" in the
--   `frames` bucket. Storage policies authorize an object iff that first segment is a
--   project the current user owns (via the same projects ownership check). Buckets are
--   private (public=false); the app serves objects through signed URLs.

-- ---------------------------------------------------------------------------
-- Reusable ownership predicate for child tables.
-- Returns true iff the given project_id belongs to a project owned by the caller.
-- SECURITY: marked stable + reads only via RLS-respecting current_setting in auth.uid().
-- ---------------------------------------------------------------------------
create or replace function public.is_project_owner(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.projects p
    where p.project_id = target_project_id
      and p.owner_user_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- projects — owner-scoped directly via owner_user_id.
-- ---------------------------------------------------------------------------
alter table public.projects enable row level security;

create policy projects_owner_select
  on public.projects for select
  using (owner_user_id = auth.uid());

create policy projects_owner_insert
  on public.projects for insert
  with check (owner_user_id = auth.uid());

create policy projects_owner_update
  on public.projects for update
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

create policy projects_owner_delete
  on public.projects for delete
  using (owner_user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- conversation_messages — scoped via parent project.
-- ---------------------------------------------------------------------------
alter table public.conversation_messages enable row level security;

create policy conversation_messages_owner_select
  on public.conversation_messages for select
  using (public.is_project_owner(project_id));

create policy conversation_messages_owner_insert
  on public.conversation_messages for insert
  with check (public.is_project_owner(project_id));

create policy conversation_messages_owner_update
  on public.conversation_messages for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy conversation_messages_owner_delete
  on public.conversation_messages for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- scenes — scoped via parent project.
-- ---------------------------------------------------------------------------
alter table public.scenes enable row level security;

create policy scenes_owner_select
  on public.scenes for select
  using (public.is_project_owner(project_id));

create policy scenes_owner_insert
  on public.scenes for insert
  with check (public.is_project_owner(project_id));

create policy scenes_owner_update
  on public.scenes for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy scenes_owner_delete
  on public.scenes for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- frames — scoped via parent project (Realtime: owner select allowed).
-- ---------------------------------------------------------------------------
alter table public.frames enable row level security;

create policy frames_owner_select
  on public.frames for select
  using (public.is_project_owner(project_id));

create policy frames_owner_insert
  on public.frames for insert
  with check (public.is_project_owner(project_id));

create policy frames_owner_update
  on public.frames for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy frames_owner_delete
  on public.frames for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- clips — scoped via parent project (Realtime: owner select allowed).
-- ---------------------------------------------------------------------------
alter table public.clips enable row level security;

create policy clips_owner_select
  on public.clips for select
  using (public.is_project_owner(project_id));

create policy clips_owner_insert
  on public.clips for insert
  with check (public.is_project_owner(project_id));

create policy clips_owner_update
  on public.clips for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy clips_owner_delete
  on public.clips for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- reference_assets — scoped via parent project.
-- ---------------------------------------------------------------------------
alter table public.reference_assets enable row level security;

create policy reference_assets_owner_select
  on public.reference_assets for select
  using (public.is_project_owner(project_id));

create policy reference_assets_owner_insert
  on public.reference_assets for insert
  with check (public.is_project_owner(project_id));

create policy reference_assets_owner_update
  on public.reference_assets for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy reference_assets_owner_delete
  on public.reference_assets for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- reels — scoped via parent project (Realtime: owner select allowed).
-- ---------------------------------------------------------------------------
alter table public.reels enable row level security;

create policy reels_owner_select
  on public.reels for select
  using (public.is_project_owner(project_id));

create policy reels_owner_insert
  on public.reels for insert
  with check (public.is_project_owner(project_id));

create policy reels_owner_update
  on public.reels for update
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

create policy reels_owner_delete
  on public.reels for delete
  using (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- Storage buckets — four private buckets, served via signed URLs.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('references', 'references', false),
  ('frames', 'frames', false),
  ('clips', 'clips', false),
  ('reels', 'reels', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Storage object RLS — owner-only access, scoped by the first path segment
-- (the project_id) of each object name. One policy set per bucket per verb.
--
-- storage.foldername(name) returns the path segments as a text[]; element [1]
-- is the top-level folder, which our convention sets to the owning project_id.
-- ---------------------------------------------------------------------------

-- references bucket -----------------------------------------------------------
create policy storage_references_owner_select
  on storage.objects for select
  using (
    bucket_id = 'references'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_references_owner_insert
  on storage.objects for insert
  with check (
    bucket_id = 'references'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_references_owner_update
  on storage.objects for update
  using (
    bucket_id = 'references'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'references'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_references_owner_delete
  on storage.objects for delete
  using (
    bucket_id = 'references'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

-- frames bucket ---------------------------------------------------------------
create policy storage_frames_owner_select
  on storage.objects for select
  using (
    bucket_id = 'frames'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_frames_owner_insert
  on storage.objects for insert
  with check (
    bucket_id = 'frames'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_frames_owner_update
  on storage.objects for update
  using (
    bucket_id = 'frames'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'frames'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_frames_owner_delete
  on storage.objects for delete
  using (
    bucket_id = 'frames'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

-- clips bucket ----------------------------------------------------------------
create policy storage_clips_owner_select
  on storage.objects for select
  using (
    bucket_id = 'clips'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_clips_owner_insert
  on storage.objects for insert
  with check (
    bucket_id = 'clips'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_clips_owner_update
  on storage.objects for update
  using (
    bucket_id = 'clips'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'clips'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_clips_owner_delete
  on storage.objects for delete
  using (
    bucket_id = 'clips'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

-- reels bucket ----------------------------------------------------------------
create policy storage_reels_owner_select
  on storage.objects for select
  using (
    bucket_id = 'reels'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_reels_owner_insert
  on storage.objects for insert
  with check (
    bucket_id = 'reels'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_reels_owner_update
  on storage.objects for update
  using (
    bucket_id = 'reels'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'reels'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );

create policy storage_reels_owner_delete
  on storage.objects for delete
  using (
    bucket_id = 'reels'
    and public.is_project_owner((storage.foldername(name))[1]::uuid)
  );
