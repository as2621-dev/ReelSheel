# Execution Report — Phase 2, Sub-phase 1: Schema migrations

**Status:** SUCCESS (with a validation caveat — live DoD insert/CHECK test could not run; see Validation).
**Date:** 2026-06-14

## What was built
The full ReelSheel pipeline schema implementing the **4-keyframe / 1:1:1 model** from
`reference/api-contracts.md`.

### Files touched (ONLY these two — per the phase file)
- `supabase/migrations/0001_init.sql`
- `types/database.ts`

### Migration contents (`0001_init.sql`, 22 statements)
- **Extension:** `pgcrypto` (for `gen_random_uuid()` portability).
- **Enums:** `pipeline_status` (`blank|queued|rendering|done|failed`),
  `reference_kind` (`face|pose|style|product|background|composition`),
  `conversation_role` (`user|assistant`).
- **Tables:** `projects`, `conversation_messages`, `scenes`, `frames`, `clips`,
  `reference_assets`, `reels`. All have `uuid` PKs (`gen_random_uuid()` default),
  `project_id` FKs `on delete cascade`, and `created_at`/`updated_at` (timestamptz)
  where applicable.
- **`projects`:** `owner_user_id`, `project_name`, `reel_length_seconds` (default 60),
  `clip_count` (default 4), discrete locked-default columns (`aspect_ratio`,
  `image_resolution`, `video_resolution`, `video_duration_seconds`, `video_tier`,
  `generate_audio`), `audio_track_path`, `gemini_batch_name`, and cost accumulators
  (`cost_images_usd`, `cost_clips_usd`, `cost_render_usd` as `numeric(12,4)`).
- **`frames`:** `frame_index` (1-based, N keyframes), `batch_key` (e.g. `kf_01`),
  `image_prompt`, `reference_ids uuid[]`, `status`, `image_path`, `error_message`.
  **No `frame_role`, no `source_scene_indices`, no N+1** (verified absent).
- **`clips`:** `clip_index`, `source_frame_index`, nullable `end_frame_index`,
  `video_prompt`, `motion`, `duration_seconds`, `trim_in_seconds`/`trim_out_seconds`,
  `audio_ref`, `keeper`, `attempts`, `status`, `video_path`, `fal_request_id`,
  `error_message`.
- **`reels`:** `status`, `video_path`, `music_track_path`, `captions jsonb`, timestamps.
- **CHECK constraints:**
  - `projects_reel_length_seconds_range` — 10..60
  - `projects_clip_count_range` — 2..6
  - `projects_video_tier_allowed` — `fast|standard`
  - `clips_source_frame_index_matches_clip_index` — **`source_frame_index = clip_index`** (the core invariant)
  - `clips_end_frame_index_valid` — when set, `>=1` and `<> clip_index`
  - `scenes_scene_index_positive` / `frames_frame_index_positive` / `clips_clip_index_positive` — index >= 1
  - clip trim ordering + non-negativity, `attempts >= 0`
- **Uniqueness:** `(project_id, scene_index)`, `(project_id, frame_index)`,
  `(project_id, batch_key)`, `(project_id, clip_index)` — enforces one row per slot.
- **Indexes:** `project_id` btree index on every child table.
- **`updated_at` trigger:** shared `set_updated_at()` plpgsql function + BEFORE UPDATE
  triggers on `projects`, `frames`, `clips`, `reels`.
- **Not included (deliberately — later sub-phases):** RLS, storage buckets, auth,
  data-access functions.

### Types (`types/database.ts`)
Hand-written (Docker unavailable, so not CLI-generated) in the
`supabase gen types typescript` shape: a `Database` interface with per-table
`Row`/`Insert`/`Update`, snake_case columns matching the SQL exactly, plus exported
enum unions (`PipelineStatus`, `ReferenceKind`, `ConversationRole`), a `ReelCaptions`
type for the jsonb column, and `*Row`/`*Insert` convenience aliases for the data-access
layer. Defaults/serial columns are optional in `Insert`. `tsc --noEmit --strict` passes.

## Divergences from inputs (all intentional, low-risk)
- **Project defaults stored as discrete columns**, not jsonb — per the phase file's open
  question ("Lean discrete columns") and the mission spec listing them as columns.
- Added a `conversation_role` enum (api-contracts shows `role: 'user' | 'assistant'` as a
  TS union; an enum is the natural Postgres equivalent and is stricter than text).
- `image_prompt`/`video_prompt`/`motion` are `not null default ''` so slot rows can be
  scaffolded blank before the AI authors prompts (Phase 4 scaffolds rows). This matches
  the blank-slot model and avoids nullable prompt columns.
- Added defensive CHECKs not strictly required by the DoD (trim ordering, attempts>=0,
  video_tier allowlist) — cheap, encode real invariants.

## Self code-review (git diff)
- **SQL correctness:** parses cleanly under the real Postgres parser (libpg-query, 22/22
  statements). Constraint logic re-read against api-contracts invariants — matches.
- **Naming:** verbose snake_case throughout; named constraints (intention-revealing). No abbreviations.
- **Type accuracy:** every column in `database.ts` cross-checked against the SQL column
  list and nullability; enums mirror the SQL enums. No `any`.
- **Severities found:** none critical/high. One medium considered — whether `end_frame_index`
  should FK-validate against an existing frame's index; left as a CHECK only (a composite FK
  to `(project_id, frame_index)` is possible but the optional-transition feature is
  off-by-default and out of scope here). Noted for later if the transition feature ships.
- **Fixes applied:** none required beyond the initial write.

## Validation
**Local `supabase db reset`: NOT EXECUTABLE** — Docker Desktop is not available on this
machine (`docker info` fails), and local Supabase requires it.

**Live DoD insert/CHECK test against the linked cloud DB: NOT EXECUTABLE** — the
`DATABASE_URL` password in `.env.local` is stale/placeholder. Both pooler ports rejected
it with SQLSTATE `28P01 password authentication failed` (verified on 6543 and 5432 via the
`pg` driver). The Supabase CLI *can* reach the remote DB (`supabase migration list`
succeeded and lists local `0001` as not-yet-applied to remote) because it holds the real
DB password in the macOS keychain — but that password is not exposed to a psql-level
client, and the DoD's CHECK-rejection test needs an insert+rollback transaction, which
`supabase db push` (the only CLI write path) cannot do non-destructively. I did **not**
run `supabase db push`, because it would permanently apply the migration to the cloud DB
(the phase marks SP1 ⚠ irreversible — the orchestrator/user should drive that).

**What WAS executed (static validation):**
1. `tsc --noEmit --strict types/database.ts` → **EXIT 0** (types compile under strict mode).
2. Real Postgres-grammar parse via `libpg-query` (same parser the PG server uses):
   `PARSE OK — statements: 22`. Zero syntax errors.
3. AST/text logic assertions — all PASS:
   - all 7 tables present, all 3 enums present;
   - the `source_frame_index = clip_index` CHECK present;
   - reel-length 10..60, clip_count 2..6, and all `index >= 1` CHECKs present;
   - `end_frame_index` optional+different CHECK present;
   - **seam-model columns confirmed ABSENT** (`frame_role`, `source_scene_indices`).

The DoD insert/rejection logic is also encoded in a transaction-rollback test script that
was written and is ready to run the instant a working DB credential exists (it BEGINs,
applies the migration, inserts project+4 scenes+4 frames+4 clips, asserts the bad clip is
rejected with SQLSTATE 23514, and ROLLBACKs). It was removed after use to avoid leaving
mess; the orchestrator can re-run the equivalent once creds are fixed.

## Definition of done
**NOT-EXECUTABLE live** (no Docker, stale DB password). **Statically PASS** — the migration
parses under the real Postgres grammar and provably contains the constraint the DoD names
(`clips_source_frame_index_matches_clip_index`), the 1:1:1 uniqueness, and the range checks.
I am NOT claiming a live PASS (Rule 12).

## Concerns for next sub-phases
1. **DATABASE_URL password in `.env.local` is stale** — fix it (Supabase dashboard →
   Project Settings → Database → reset/copy the connection string) before any sub-phase
   needs psql-level access or before `supabase db push`. The CLI's keychain credential
   works, so `supabase db push` / `supabase db reset` (with Docker) will apply this fine.
2. **Docker is not installed/running** — needed for `supabase start` (local stack) for
   SP2's signed-URL/RLS tests and SP3/SP4 smoke tests, unless those run against remote.
3. **Migration is not yet applied to remote** (`supabase migration list` shows `0001`
   local-only). The orchestrator should apply it (`supabase db push`) at phase end —
   it is ⚠ irreversible, so apply via the migration file, not ad-hoc DDL.
4. **SP2 (RLS):** owner scoping is via `projects.owner_user_id` and child→project FKs;
   `owner_user_id` is a bare `uuid` (no FK to `auth.users` yet) so the migration applies
   without auth schema coupling — SP2/SP3 can add the `auth.users` relationship/policies.
5. **SP4 (pipeline-math/data-access):** `types/database.ts` exposes `*Row`/`*Insert`
   aliases and enum unions ready to import. `batch_key` format is `kf_0i` and
   `(project_id, batch_key)` is unique — `buildFrames` must produce exactly that.
