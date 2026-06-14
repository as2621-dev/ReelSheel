# Execution Report — Phase 2, Sub-phase 2: RLS policies + storage buckets

**Status:** SUCCESS
**Date:** 2026-06-14
**Files touched:** `supabase/migrations/0002_rls_storage.sql` (new — only file touched)

## What shipped
- **RLS enabled** on all 7 pipeline tables: `projects`, `conversation_messages`, `scenes`,
  `frames`, `clips`, `reference_assets`, `reels`.
  - `projects` scoped directly by `owner_user_id = auth.uid()`.
  - All child tables scoped via parent project using a `SECURITY DEFINER stable`
    helper `public.is_project_owner(target_project_id uuid)` (EXISTS on `projects` +
    `owner_user_id = auth.uid()`). Helper centralizes the predicate (DRY) and avoids
    per-row recursive RLS evaluation on the parent.
  - Per-table policies for SELECT / INSERT / UPDATE / DELETE. SELECT permits the owner
    so Realtime works for `frames`/`clips`/`reels`.
- **Four private storage buckets** created: `references`, `frames`, `clips`, `reels`
  (`public=false`), via `insert into storage.buckets ... on conflict do nothing`.
- **Storage object RLS** (per bucket, per verb) authorizing only the owning user, scoped
  by the first path segment of the object name = the owning `project_id`
  (`(storage.foldername(name))[1]::uuid` passed to `is_project_owner`).

## Decisions (documented)
- **No FK from `projects.owner_user_id` to `auth.users(id)`.** Policies reference
  `auth.uid()` directly (reads the JWT `sub` claim at query time), which needs no FK.
  Adding one would be extra coupling with zero policy benefit — kept simpler + correct.
- **Storage path convention:** object names are `<project_id>/<filename>`; the first
  folder is the owning project. A malformed (non-UUID) first segment fails the `::uuid`
  cast and is denied — safe-by-default.

## Validation (live, local stack)

| Check | Command (abridged) | Result |
|---|---|---|
| Migration applies | `supabase db reset` | PASS — `Applying migration 0002_rls_storage.sql` clean |
| Owner sees own rows | psql, JWT sub=A, `count(*) from projects/frames` | PASS — 1 / 1 |
| Non-owner sees 0 | psql, JWT sub=B, `count(*) from projects/frames` | PASS — 0 / 0 |
| Owner INSERT allowed | psql, JWT sub=A, insert own project | PASS — inserted |
| Non-owner forged INSERT blocked | psql, JWT sub=B, insert with owner=A | PASS — `new row violates row-level security policy` |
| 4 private buckets | `select id, public from storage.buckets` | PASS — clips/frames/reels/references all `public=f` |
| Upload object | `POST /storage/v1/object/frames/<proj>/kf_01_test.txt` (service_role JWT) | PASS — http 200 |
| Create signed URL | `POST /storage/v1/object/sign/frames/...` | PASS — `signedURL` returned |
| Signed URL resolves | `GET /storage/v1<signedURL>` | PASS — http 200, content `hello-reelsheel` |
| Storage RLS owner-scoped | psql JWT A vs B on `storage.objects` | PASS — A sees 1, B sees 0 |

Note: the new `sb_secret_...` / `sb_publishable_...` key formats are NOT accepted as
bearer tokens by the Storage REST API (returned `403 Invalid Compact JWS`). The
JWT-format `SERVICE_ROLE_KEY` from `supabase status -o env` works. (SP3/SP4 relevant.)

Test data + temp files cleaned up after validation.

## Definition of Done — PASS
1. Non-owner query returns 0 rows; owner returns own rows. ✅
2. Four buckets exist and are private. ✅
3. Signed URL generated (and resolves) for an uploaded test object. ✅

## Concerns for SP3 / SP4
- **Key format mismatch (high):** Storage (and likely auth) REST endpoints reject the
  `sb_secret_/sb_publishable_` keys. SP3 `@supabase/ssr` clients and any SP4 server-side
  storage uploads must use the **JWT-format** anon/service_role keys. Confirm which keys
  `.env.local` carries before wiring clients. (Do not edit `.env.local`.)
- **Storage path contract:** SP4 data-access / any upload code MUST write objects under
  `<project_id>/...` or storage RLS will deny non-service-role access. Make this the
  canonical path builder in the data layer.
- **`is_project_owner` is `SECURITY DEFINER`:** intentional so the EXISTS check on
  `projects` isn't itself re-filtered by `projects` RLS. `search_path` is pinned to
  `public`. SP4 should rely on it rather than re-implementing the predicate.
- Service-role writes (Trigger tasks / server routes) bypass RLS by design — they must
  set `owner_user_id` / project paths correctly since RLS won't catch mistakes there.
