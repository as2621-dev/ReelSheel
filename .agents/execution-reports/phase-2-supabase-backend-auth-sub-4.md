# Phase 2 — Sub-phase 4: Typed data-access layer + pipeline-math

**Status:** SUCCESS
**Date:** 2026-06-14

## What shipped
- Typed CRUD per entity, snake_case DB ↔ camelCase TS mapping at the boundary, using the
  cookie-bound server Supabase client (RLS applies). Every function accepts an optional
  injectable `SupabaseClient` (used by the smoke script; default = server client).
- `lib/pipeline-math.ts` — pure, deterministic helpers (`buildFrames`, `buildClips`,
  `assertPipelineInvariants`, `batchKeyForSlot`) encoding the 4-keyframe / 1:1:1 model.
- `lib/pipeline-math.test.ts` — 12 vitest cases that pass for correct output and **fail**
  if the 1:1:1 mapping / slot identity / `kf_0N` batch_key drifts.

## Files touched
- `lib/data/projects.ts`, `lib/data/messages.ts`, `lib/data/scenes.ts`,
  `lib/data/frames.ts`, `lib/data/clips.ts`, `lib/data/references.ts`, `lib/data/reels.ts`
- `lib/pipeline-math.ts`, `lib/pipeline-math.test.ts`
- `package.json` (added `vitest` devDep + `"test": "vitest run"`), `package-lock.json`

Throwaway smoke script (`smoke-projects.mts`) was created, run, and **deleted**.
`supabase/config.toml` was auto-modified by the Supabase CLI during the smoke run
(analytics enabled→false) and **reverted via `git checkout`** — left untouched per constraint.
`.env.local` was never touched.

## Validation
- **`npm test`: PASS** — `Test Files 1 passed (1) / Tests 12 passed (12)`.
- **Rule-9 negative check: PASS** — temporarily neutering `assertPipelineInvariants` to a
  no-op caused **4 tests to fail** (the broken-frames-length, broken-clips-length,
  wrong-source-frame-index, and batch_key-drift cases). Guard restored; 12 pass again.
- **`npx tsc --noEmit`: PASS** (exit 0, clean).
- **`npx biome lint` on the new files: PASS** (exit 0).
- **Live smoke (create→read→delete `project` vs local DB on 127.0.0.1:54321 with
  SERVICE_ROLE_KEY): PASS.** Output:
  - `CREATED: {"projectId":"e476399b-…","projectName":"smoke_test_project","reelLengthSeconds":60,"clipCount":4,"defaults":{"aspectRatio":"9:16","imageResolution":"2K","videoResolution":"480p","videoDurationSeconds":15,"videoTier":"fast","generateAudio":false}}`
  - `READ-BACK OK` (name + clipCount + defaults round-trip)
  - `DELETED + VERIFIED GONE` → `SMOKE PASS`
  - Confirms snake_case↔camelCase mapping and the nested `defaults` projection.

## DoD: PASS
`npm test` green; tests fail on broken 1:1:1 / slot identity (proven); data-access typechecks;
project row create→read round-trips against the local DB.

## Concerns for Phase 3/4
- **batch_key format:** `buildFrames` emits `kf_01`..`kf_06` (zero-pad to 2). Matches SP1's
  `(project_id, batch_key)` UNIQUE. clip_count is capped at 6, so 2 digits always suffice;
  if the cap ever rises past 99, revisit padding.
- **`buildClips` rounding:** durations are `reel/clipCount` rounded to ms (e.g. 10s/3 →
  3.333s each = 9.999s). The contract's `sum(trim_out - trim_in) <= reel_length_seconds`
  holds, but Phase-4 scaffolding may want to absorb the remainder into the last clip if exact
  reel length matters for stitching. Flagged, not fixed (out of SP4 scope).
- **Scaffolding wiring is deferred to Phase 4** (per phase "Out of scope"): SP4 ships the
  helpers + per-entity `createFrames`/`createClips`/`createScenes` batch inserts, but does not
  itself call them on project creation. Phase 4 must call `assertPipelineInvariants(frames,
  clips, clipCount)` before inserting.
- **`source_frame_index` is intentionally NOT patchable** in `updateClip` — the 1:1 identity
  is owned by pipeline-math, not ad-hoc edits. `end_frame_index` (optional transition) is
  patchable. Phase 4 should respect this.
- **No realtime/storage-signed-URL helpers** here (SP2/other scope). Frames/clips/reels
  domain types expose `*Path` + `status` fields the Realtime UI in Phase 3 will read.
- **Vitest needs no config** — pipeline-math imports `@/types/database` as a type-only import,
  which esbuild strips, so no `@/` alias resolution is required at test runtime. If a future
  test imports runtime code via `@/`, add a `vitest.config.ts` with the alias.
