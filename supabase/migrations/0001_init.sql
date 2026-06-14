-- Migration 0001 — initial pipeline schema (ReelSheel M1).
--
-- Implements the 4-keyframe / 1:1:1 data model from reference/api-contracts.md:
-- a reel of N clips owns N scenes -> N keyframes (frames) -> N clips, mapped 1:1:1
-- by slot index 1..N. There is NO shared seam and NO N+1 frame; clip[i] animates
-- exactly one source frame whose index equals the clip's own index.
--
-- Scope (Sub-phase 1): tables, enums, FKs, *_at timestamps, and CHECK constraints
-- encoding the invariants. NO RLS, storage buckets, auth, or data-access functions
-- (those are later sub-phases).

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
-- gen_random_uuid() lives in pgcrypto on older PG; available natively on PG13+,
-- but enabling pgcrypto is harmless and keeps the default portable.
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

-- Shared artifact lifecycle for frames, clips, and reels.
create type pipeline_status as enum (
  'blank',      -- not started (empty slot)
  'queued',     -- enqueued to Trigger / Gemini-batch / fal, awaiting a worker
  'rendering',  -- Gemini / fal / Remotion actively producing
  'done',       -- artifact stored, *_path populated
  'failed'      -- see error_message; user can retry (redo)
);

-- Nano Banana Pro reference-role assignment, bound explicitly when authoring a prompt.
create type reference_kind as enum (
  'face',
  'pose',
  'style',
  'product',
  'background',
  'composition'
);

-- Conversation author role (chat is plain text; no status bars).
create type conversation_role as enum (
  'user',
  'assistant'
);

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create table projects (
  project_id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,                              -- single-user MVP, scoped from day one
  project_name text not null,                               -- shown in the projects rail

  reel_length_seconds integer not null default 60,          -- 10..60
  clip_count integer not null default 4,                    -- 2..6 -> implies clip_count frames (1:1)

  -- Locked pipeline defaults (stored as discrete, queryable columns).
  aspect_ratio text not null default '9:16',
  image_resolution text not null default '2K',
  video_resolution text not null default '480p',
  video_duration_seconds integer not null default 15,
  video_tier text not null default 'fast',                  -- 'fast' | 'standard'
  generate_audio boolean not null default false,

  audio_track_path text,                                    -- optional music track (Storage), overlaid at stitch
  gemini_batch_name text,                                   -- Stage-1 Gemini Batch job name (persist to resume polling)

  -- Cost accumulators (USD), one per pipeline stage.
  cost_images_usd numeric(12, 4) not null default 0,        -- Stage 1
  cost_clips_usd numeric(12, 4) not null default 0,         -- Stage 2
  cost_render_usd numeric(12, 4) not null default 0,        -- Stage 3

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint projects_reel_length_seconds_range
    check (reel_length_seconds between 10 and 60),
  constraint projects_clip_count_range
    check (clip_count between 2 and 6),
  constraint projects_video_tier_allowed
    check (video_tier in ('fast', 'standard'))
);

-- ---------------------------------------------------------------------------
-- conversation_messages
-- ---------------------------------------------------------------------------
create table conversation_messages (
  message_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  role conversation_role not null,
  body text not null,                                       -- plain text
  created_at timestamptz not null default now()
);

create index conversation_messages_project_id_idx
  on conversation_messages (project_id);

-- ---------------------------------------------------------------------------
-- scenes  (one scene per clip/slot; scene_index 1..clip_count)
-- ---------------------------------------------------------------------------
create table scenes (
  scene_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  scene_index integer not null,                            -- 1..clip_count
  scene_title text not null,                               -- e.g. "Cold open"
  scene_description text not null,                         -- the brief the AI wrote / user edited
  scene_span_label text not null,                         -- e.g. "0-15s" (display only)
  created_at timestamptz not null default now(),

  constraint scenes_scene_index_positive check (scene_index >= 1),
  constraint scenes_project_scene_index_unique unique (project_id, scene_index)
);

create index scenes_project_id_idx on scenes (project_id);

-- ---------------------------------------------------------------------------
-- frames  (N keyframes, 1:1 with scenes; frame_index 1..clip_count)
-- ---------------------------------------------------------------------------
create table frames (
  frame_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  frame_index integer not null,                           -- 1..clip_count (N keyframes)
  batch_key text not null,                                -- deterministic slot key, e.g. "kf_01"
  image_prompt text not null default '',                 -- Nano Banana Pro prompt
  reference_ids uuid[] not null default '{}',            -- ReferenceAsset ids attached to THIS frame
  status pipeline_status not null default 'blank',
  image_path text,                                        -- Storage path once done (2K, 9:16 PNG)
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint frames_frame_index_positive check (frame_index >= 1),
  constraint frames_project_frame_index_unique unique (project_id, frame_index),
  constraint frames_project_batch_key_unique unique (project_id, batch_key)
);

create index frames_project_id_idx on frames (project_id);

-- ---------------------------------------------------------------------------
-- clips  (1:1 with frames; clip_index 1..clip_count; source_frame_index = clip_index)
-- ---------------------------------------------------------------------------
create table clips (
  clip_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  clip_index integer not null,                            -- 1..clip_count
  source_frame_index integer not null,                   -- = clip_index (the single keyframe animated)
  end_frame_index integer,                               -- optional later frame for a start->end transition
  video_prompt text not null default '',                 -- Seedance 6-part prompt
  motion text not null default '',                        -- short "what moves + camera" note
  duration_seconds integer not null default 15,          -- default 15 (or reel_length_seconds / clip_count)
  trim_in_seconds integer not null default 0,            -- editor in-point
  trim_out_seconds integer not null default 15,          -- editor out-point (default duration_seconds)
  audio_ref text,                                         -- optional per-clip audio ref
  keeper boolean not null default false,                 -- mark to re-render at higher tier/res
  attempts integer not null default 0,                   -- retry counter
  status pipeline_status not null default 'blank',
  video_path text,                                        -- 480p 9:16 MP4 once done
  fal_request_id text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint clips_clip_index_positive check (clip_index >= 1),
  -- Core 1:1:1 invariant: each clip animates exactly its own keyframe.
  constraint clips_source_frame_index_matches_clip_index
    check (source_frame_index = clip_index),
  -- Optional transition target, when set, must be a different valid 1-based slot.
  constraint clips_end_frame_index_valid
    check (end_frame_index is null or (end_frame_index >= 1 and end_frame_index <> clip_index)),
  constraint clips_attempts_non_negative check (attempts >= 0),
  constraint clips_trim_non_negative check (trim_in_seconds >= 0 and trim_out_seconds >= 0),
  constraint clips_trim_ordered check (trim_out_seconds >= trim_in_seconds),
  constraint clips_project_clip_index_unique unique (project_id, clip_index)
);

create index clips_project_id_idx on clips (project_id);

-- ---------------------------------------------------------------------------
-- reference_assets  (Nano Banana Pro reference images with explicit roles)
-- ---------------------------------------------------------------------------
create table reference_assets (
  reference_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  reference_kind reference_kind not null,
  asset_name text not null,                               -- e.g. "barista_face.jpg"
  image_path text not null,                               -- Storage path
  created_at timestamptz not null default now()
);

create index reference_assets_project_id_idx on reference_assets (project_id);

-- ---------------------------------------------------------------------------
-- reels  (final stitch output; 1 per project at MVP)
-- ---------------------------------------------------------------------------
create table reels (
  reel_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (project_id) on delete cascade,
  status pipeline_status not null default 'blank',        -- stitch render state
  video_path text,                                        -- final <=60s MP4 (1080x1920)
  music_track_path text,                                  -- optional, overlaid in Remotion
  captions jsonb,                                         -- { youtube, tiktok, instagram }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index reels_project_id_idx on reels (project_id);

-- ---------------------------------------------------------------------------
-- updated_at maintenance trigger
-- ---------------------------------------------------------------------------
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger projects_set_updated_at
  before update on projects
  for each row execute function set_updated_at();

create trigger frames_set_updated_at
  before update on frames
  for each row execute function set_updated_at();

create trigger clips_set_updated_at
  before update on clips
  for each row execute function set_updated_at();

create trigger reels_set_updated_at
  before update on reels
  for each row execute function set_updated_at();
