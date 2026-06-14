# Execution Report — Phase 4, Sub-phase 4 (FINAL — completes M1)

**Sub-phase:** Scaffold pipeline rows + bind UI to real data
**Status:** SUCCESS
**Date:** 2026-06-14

## What shipped

- **`lib/data/scaffold.ts`** (new) — `scaffoldPipeline(projectId, clipCount, reelSec, supabaseClient)`.
  Builds the deterministic slot descriptors via Phase 2 `pipeline-math` (`buildFrames`/`buildClips`),
  runs **`assertPipelineInvariants` BEFORE any write** (Rule 12), then **replace-not-duplicate**:
  clears the project's existing `clips` then `frames` (both `.eq("project_id", …)`, RLS-bound via the
  passed cookie client), and inserts exactly `N` `frames` (`frame_index` 1..N, `batch_key` kf_01..kf_0N,
  status `blank`) + `N` `clips` (`source_frame_index === clip_index`, `duration = reelSec/clipCount`,
  status `blank`) by reusing Phase 2 `createFrames`/`createClips`. Passes explicit empty strings /
  `[]` for the schema's `not null default …` columns (`image_prompt`, `reference_ids`, `video_prompt`,
  `motion`) — see "Fixes" below.
- **`app/api/generate/route.ts`** — at the SP3 seam marker (after `createScenes`, before the JSON
  response) calls `scaffoldPipeline(projectId, clipCount, reelSec, supabaseClient)` with the same
  cookie-bound client, and **additively** extends the response from `{ scenes, scriptMessage }` to
  `{ scenes, scriptMessage, frames, clips }` (201). SP3's existing contract is preserved.
- **`lib/studio/useProjectPipeline.ts`** (new) — client hook that reads `activeProjectId` from the
  store, and **only when it's a real uuid** (mock rail ids like `proj-…` are skipped) does an initial
  fetch of the project's `frames`/`clips` (slot order) via the **browser** client, then subscribes to a
  Supabase **Realtime** channel (`postgres_changes`, `event: "*"`, filtered `project_id=eq.…`) for both
  tables. INSERT/UPDATE upsert into the slot-ordered list; DELETE drops by PK. No polling. Tears down
  the channel + guards stale async results on unmount / project switch (`isActive` flag +
  `removeChannel`). Row→camelCase mapping mirrors `lib/data/frames.ts`/`clips.ts` (only `import type`
  from those modules so `next/headers` is never pulled into the client bundle).
- **`components/studio/FrameColumns.tsx`** — column count now = real `frames.length` when rows exist,
  else falls back to the store `clipCount` placeholder (covers no-project AND the pre-scaffold loading
  window). Per-column visual status seeds from the DB `frames.status` (mapped `PipelineStatus →
  KeyframeStatus`) and updates live via Realtime; the local Play toggle still works as the M1
  placeholder. All Phase 3 markup/styling/drag-drop/Play interactions preserved (Rule 3 — only the data
  source swapped).
- **`components/studio/VideoEditor.tsx`** — `sourceClips` now derives from the real `clips` rows
  (slot order, real `durationSeconds`) when a project is active with rows, else falls back to
  `pipeline-math.buildClips(clipCount, reelSec)`. All trim-handle / playhead / preview / ripple-stitch
  interactions and styling untouched.
- **`supabase/migrations/0003_realtime_publication.sql`** (new — **OUT-OF-LIST addition, flagged**) —
  adds `frames`, `clips`, `reels` to the `supabase_realtime` publication. See "Realtime publication"
  concern.
- **`lib/data/scaffold.integration.test.ts`** (new) — DoD proof (see Validation).

## Files touched
- `lib/data/scaffold.ts` (new)
- `app/api/generate/route.ts` (scaffold call at the seam + additive `frames`/`clips` in response)
- `lib/studio/useProjectPipeline.ts` (new — Realtime hook)
- `components/studio/FrameColumns.tsx` (rebound to real frames; placeholder fallback)
- `components/studio/VideoEditor.tsx` (rebound to real clips; placeholder fallback)
- `supabase/migrations/0003_realtime_publication.sql` (new — **outside the prescribed file list**; see below)
- `lib/data/scaffold.integration.test.ts` (new — DoD proof)
- `lib/studio/useStudioState.ts` — **NOT touched** (the hook reads the existing `activeProjectId`; no store change needed).

## Fixes applied during validation (Rule 12 — surfaced, not masked)
The first integration run returned 500. Root cause: the schema has `not null default …` columns
(`frames.image_prompt`, `frames.reference_ids '{}'`, `clips.video_prompt`, `clips.motion`).
`supabase-js` fills any key that is *present-but-`undefined`* with `null` to keep a uniform column set
across a batch insert, which violated those not-null constraints. Fix: `scaffoldPipeline` now passes
explicit empty values (`""` / `[]`) for those fields (matching the DB defaults). Re-validated green.

## Validation — PASS
Integration check drives the **real** `POST /api/generate` route against the **live local Supabase**
stack; `writeScript`/`breakdownScenes` and the cookie-bound server client are mocked (stubbed
authenticated user `founder@reelsheel.test`); no Claude call.

- **`clipCount=4`** → `201`, response carries `frames.length === 4`, `clips.length === 4`. Persisted:
  - `frames`: exactly 4, `frame_index` `[1,2,3,4]`, `batch_key` `["kf_01","kf_02","kf_03","kf_04"]`,
    all status `blank`.
  - `clips`: exactly 4, `clip_index` `[1,2,3,4]`, **`source_frame_index === clip_index`** for every
    row, `duration_seconds === 15` (60/4), all status `blank`.
  - `assertPipelineInvariants(...)` run on the **persisted** rows mapped back to descriptors — passes.
- **Re-generate with `clipCount=6`** → `201`; DB now has **6 frames / 6 clips** (NOT 10/10) —
  replace-not-duplicate proven; `kf_01..kf_06`, `source_frame_index === clip_index`,
  `duration_seconds === 10` (60/6).
- `npx tsc --noEmit` — PASS (exit 0)
- `npm run lint` (biome) — PASS (56 files, no fixes)
- `npm test` (full, live env) — PASS (**25/25**; SP1–SP3's 24 + this scaffold test)
- `npm run build` (next build) — PASS (exit 0); `/api/generate` dynamic, `/studio` builds (12.2 kB).

## No-active-project fallback (milestone-e2e relevant) — verified by code
Default `activeProjectId` is the mock `proj-cozy-autumn-barista` (non-uuid) → `hasActiveProject` false →
`useProjectPipeline` stays idle (empty rows). FrameColumns falls back to store `clipCount` columns;
VideoEditor falls back to `buildClips(clipCount, reelSec)`. Also covered: a real (uuid) project whose
scaffold rows haven't arrived yet (`frames.length === 0`) still falls back to the `clipCount`
placeholder rather than rendering an empty panel. `/studio` renders for a brand-new session. (build green)

## Definition of done — PASS
- 4 `Frame` rows (`frame_index` 1–4, `batch_key` kf_01..kf_04) — proven.
- 4 `Clip` rows with `source_frame_index` 1–4 and `clip[i].source_frame_index === i` — proven.
- `assertPipelineInvariants` passes (called pre-insert in scaffold; re-asserted on persisted rows in the test).
- Re-generating with a new clip count REPLACES the skeleton (6/6, not 10/10) — proven.
- Studio frame-column count = `frames.length`, fed by Realtime (initial fetch + `postgres_changes`
  subscription, no polling; cleanup on unmount/switch) — wired; live UI update is a browser behavior
  for the milestone-end e2e to confirm.

## Concerns / focus for the milestone-end browser e2e

1. **Realtime publication (RESOLVED + flagged):** migrations 0001/0002 created `frames`/`clips`/`reels`
   but **never added them to the `supabase_realtime` publication** (it ships empty), so the Realtime hook
   would receive the initial fetch only — no live pushes. This is required by `reference/integrations.md`
   ("Realtime: enable on frames, clips, reels") and the DoD ("updates live via Realtime"). I added
   **`supabase/migrations/0003_realtime_publication.sql`** AND applied it to the live local DB.
   **Confirmed on the live DB now:** `supabase_realtime` contains `public.frames`, `public.clips`,
   `public.reels`. This migration file is **outside the prescribed 5-file list** — flagging for the
   orchestrator to keep/commit (the DoD is unmeetable without it). RLS still governs which rows a
   subscriber sees (Realtime respects read policies), so it does not widen access.
2. **e2e should focus on:** after clicking Generate on a real (signed-in) project, the frame columns
   should snap to exactly `clipCount` columns and the editor to `clipCount` clips **without a reload**,
   driven by the Realtime INSERT events — and on **re-generate with a different clip count**, the column
   count should change live (old skeleton DELETE events drop rows, new INSERTs add them). Verify the
   subscription is actually receiving events (not just the initial fetch) by changing clip count and
   regenerating in one session.
3. **Browser-client RLS:** the hook uses the anon/browser client; the live e2e must run as a real
   signed-in user (magic-link session cookie) so the `frames`/`clips` SELECT RLS policies return rows.
   If columns show the placeholder after Generate, check the session/RLS read policy before the
   subscription (per `reference/stack-notes.md`).
4. **Composer adoptProject flow:** the e2e exercises SP3's `ensureRealProjectId` → `adoptProject(uuid)`
   path, which flips `activeProjectId` to a uuid and is what makes `useProjectPipeline` go live. Confirm
   the rail's active project becomes the uuid (not the mock id) after the first Generate.
5. **DELETE replica identity:** the hook keys DELETE events by `frame_id`/`clip_id` (the PKs), which the
   default replica identity carries — no `REPLICA IDENTITY FULL` needed (noted in the migration).
