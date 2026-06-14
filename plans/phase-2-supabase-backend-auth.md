# Phase 2: Supabase Backend & Auth

**Milestone:** M1 — Studio shell + chat→script
**Status:** Not started
**Estimated effort:** M

## Goal
Email magic-link login works, the full pipeline schema is migrated with RLS and private storage buckets, and a
typed data-access layer + `pipeline-math` helpers exist (with tests) for every entity in
`reference/api-contracts.md` (the **4-keyframe, 1:1:1** model).

## Sub-phases

### Sub-phase 1: Schema migrations
- **Files touched:** `supabase/migrations/0001_init.sql`, `types/database.ts`
- **What ships:** all tables from `api-contracts.md` — `projects`, `conversation_messages`, `scenes`, `frames`,
  `clips`, `reference_assets`, `reels` — with the `pipeline_status` and `reference_kind`
  (`face|pose|style|product|background|composition`) enums, FKs, `*_at` timestamps, project locked-default
  columns (`aspect_ratio`, `image_resolution`, `video_resolution`, `video_duration_seconds`, `video_tier`,
  `generate_audio`) + `gemini_batch_name` + cost accumulators, and CHECK constraints encoding the invariants
  (reel length 10–60, clip_count 2–6, `clip.source_frame_index = clip.clip_index`, `frame.frame_index`/
  `scene.scene_index`/`clip.clip_index` in `1..clip_count`).
- **Definition of done:** `supabase db reset` applies cleanly; inserting a project + 4 scenes + 4 frames + 4
  clips for `clip_count=4` succeeds, and a row violating `clip.source_frame_index = clip.clip_index` is
  rejected by a CHECK.
- **Dependencies:** none
- ⚠ irreversible (initial DB migration — low risk, but mark for `/run-phase` care)

### Sub-phase 2: RLS policies + storage buckets
- **Files touched:** `supabase/migrations/0002_rls_storage.sql`
- **What ships:** RLS enabled on every table, scoped by `owner_user_id` (via the parent `project`); private
  storage buckets `references`, `frames`, `clips`, `reels`; read policies that permit Realtime for the owner.
- **Definition of done:** querying as a non-owner returns 0 rows; as owner returns own rows; the four buckets
  exist and are private; a signed URL can be generated for an uploaded test object.
- **Dependencies:** Sub-phase 1
- ⚠ irreversible (migration)

### Sub-phase 3: Auth (magic-link) + gated session
- **Files touched:** `lib/supabase/client.ts`, `lib/supabase/server.ts`, `app/login/page.tsx`,
  `app/auth/callback/route.ts`, `middleware.ts`
- **What ships:** `@supabase/ssr` browser + server clients; email magic-link login at `/login`; the
  `/auth/callback` exchange sets the session cookie; `middleware` gates `/studio` (redirect to `/login` when
  signed out).
- **Definition of done:** requesting a magic link then completing the callback establishes a session; visiting
  `/studio` while signed out 302-redirects to `/login`; while signed in renders the Phase 1 shell.
- **Dependencies:** Sub-phase 1

### Sub-phase 4: Typed data-access layer + pipeline-math
- **Files touched:** `lib/data/projects.ts`, `lib/data/messages.ts`, `lib/data/scenes.ts`,
  `lib/data/frames.ts`, `lib/data/clips.ts`, `lib/data/references.ts`, `lib/data/reels.ts`,
  `lib/pipeline-math.ts`, `lib/pipeline-math.test.ts`
- **What ships:** typed CRUD functions per entity (snake_case↔camelCase mapping against `types/database.ts`)
  and the pure `pipeline-math` helpers — `buildFrames(clipCount)` (`N` frames, `frame_index` 1..N, `batch_key`
  `kf_0i`), `buildClips(clipCount, reelSec)` (`N` clips, `source_frame_index = clip_index`, durations
  `reelSec/clipCount`), and an `assertPipelineInvariants` guard (1:1:1 mapping + slot indexing).
- **Definition of done:** `npm test` runs `pipeline-math.test.ts` green, and the tests **fail** if the 1:1:1
  scene→frame→clip mapping or the slot identity (`clip[i].source_frame_index === i`) is broken (Rule 9);
  data-access functions typecheck; a smoke create→read round-trips a `project` row.
- **Dependencies:** Sub-phase 1, Sub-phase 3

## Phase-level definition of done
A signed-in user has a Supabase project where: the schema is migrated with RLS on, the four buckets exist,
`/studio` is auth-gated, and `pipeline-math` tests pass (and would fail on a broken 1:1:1 mapping).
Data-access functions compile against the generated DB types.

## Out of scope
No chat/AI generation (Phase 4), no Studio UI columns (Phase 3), no Trigger.dev tasks (M2+), no
project-creation row-scaffolding logic (Phase 4 uses these helpers to do it). No actual image/video
generation — that's M2 (Gemini Batch) / M3 (Seedance).

## Open questions
- Magic-link vs password for the single user? Lean magic-link (master-plan open question #1). If email
  delivery is awkward in local dev, allow a dev-only OTP bypass.
- Store project defaults as discrete columns or a single `jsonb`? Lean discrete columns (queryable, typed).

## Self-critique

**Product lens:** PASS. Auth + persistence are required for the brief's MVP ("a real saved script and scenes").
Nothing here exceeds the brief (single-user scope honored; rows are owner-scoped but no teams UI). The
pipeline-math tests in SP4 de-risk the **in-M1-reachable** part of the product's core insight — that the
`N`-keyframe / 1:1:1 data model is coherent — which is the right thing to lock down first. The brief's
generation-side riskiest assumption remains correctly deferred to M3 (no keyframes/clips are generated yet).

**Engineering lens:** PASS. All within Supabase + the chosen stack. DoDs are concretely checkable (a CHECK
rejects a bad row; non-owner select returns 0; redirect on signed-out; a unit test fails on a broken slot
mapping). SP4 (last) does not prematurely cement an external API — data-access is internal and follows from
the schema in SP1. SP1 (schema) and SP4 (access layer) are genuinely different (DDL vs typed TS functions),
not the same thing split. SP2 (RLS) and SP3 (auth) are independent of each other but both depend on SP1.

**Risk lens:** PASS with markers. No two sub-phases edit the same file (each migration is a new numbered file;
data-access files are per-entity). SP4 includes the pipeline-math tests (Rule 9). **Irreversible:** SP1 and
SP2 are DB migrations — marked ⚠; risk is low (greenfield, no data yet) but `/run-phase` should apply via
migration files, never ad-hoc DDL, so they replay cleanly. Painting-into-a-corner check: SP4 needs SP1's
schema and SP3's session (for an authed smoke insert) — both precede it; order holds.

**Irreversible sub-phases:** Sub-phase 1 (initial schema migration), Sub-phase 2 (RLS + storage migration).
