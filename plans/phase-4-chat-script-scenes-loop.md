# Phase 4: Chat → Script → Scenes Loop

**Milestone:** M1 — Studio shell + chat→script
**Status:** Not started
**Estimated effort:** M

## Goal
A real project end-to-end: the user brainstorms in chat with Claude, sets length + clips, hits Generate, and
the AI writes a script + `N` scene descriptions that persist to Supabase — then the pipeline scaffolds the
correct `N` blank frame rows + `N` blank clip rows (1:1:1 with scenes), and the Studio columns/editor render
from those **real** rows (replacing Phase 3's mock state). This completes M1.

## Sub-phases

### Sub-phase 1: Claude Agent SDK judgment service + prompts
- **Files touched:** `lib/ai/claude.ts`, `lib/ai/prompts.ts`, `lib/ai/schemas.ts`, `lib/ai/ai.test.ts`
- **What ships:** typed judgment functions on the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`,
  `query()` with JSON-constrained output) — `brainstormReply(messages)` → assistant text,
  `writeScript(idea, reelSec, clipCount)` → script text, `breakdownScenes(script, clipCount)` → `Scene[]`;
  prompt constants in `prompts.ts` that encode the product rules (≤60s framing, **one scene per clip** —
  exactly `clipCount` scenes — and that each scene becomes one keyframe + one i2v clip); Zod schemas in
  `schemas.ts` validating outputs into `api-contracts.md` types. **No API key in source** — the SDK inherits
  auth from the env (`CLAUDE_CODE_OAUTH_TOKEN` in dev → `ANTHROPIC_API_KEY` in prod); see
  `reference/integrations.md` + `reference/claude-agent-sdk-automation.md` (ToS: product ships on
  `ANTHROPIC_API_KEY`).
- **Definition of done:** `npm test` with the Agent SDK **mocked** returns a validated `Scene[]` whose
  length equals `clipCount`, and rejects a malformed model response (Zod throws); no real SDK/API call in tests.
- **Dependencies:** none (uses Phase 2 types)

### Sub-phase 2: Chat API + message persistence
- **Files touched:** `app/api/projects/route.ts`, `app/api/chat/route.ts`,
  `components/studio/ChatPanel.tsx` (wire to the API), `lib/studio/useStudioState.ts` (swap mock messages for
  fetched)
- **What ships:** `POST /api/projects` creates a `Project` row (owner = session user, with the locked
  defaults); `POST /api/chat` persists the user message + the `brainstormReply` assistant message to
  `conversation_messages` and returns the reply; ChatPanel sends/loads real messages for the active project.
- **Definition of done:** `POST /api/chat` inserts exactly 2 rows and returns assistant text; reopening a
  project reloads its messages from the DB; unauthenticated requests get 401 (`ErrorResponse` shape).
- **Dependencies:** Sub-phase 1; Phase 2 (data-access, auth)

### Sub-phase 3: Generate script + scenes (the Generate button)
- **Files touched:** `app/api/generate/route.ts`, `components/studio/Composer.tsx` (wire Generate)
- **What ships:** the Generate button posts `{ projectId, reelSec, clipCount }`; the route calls `writeScript`
  then `breakdownScenes`, persists the script as an assistant message and `N` `Scene` rows
  (`scene_index` 1..N, title, description, span label), and returns them; scenes surface in the UI.
- **Definition of done:** `POST /api/generate` for `clipCount=4` inserts exactly 4 `Scene` rows with
  `scene_index` 1–4 and non-empty descriptions, plus one script message; the response drives the UI; a second
  call replaces (not duplicates) the project's scenes.
- **Dependencies:** Sub-phase 1, Sub-phase 2

### Sub-phase 4: Scaffold pipeline rows + bind UI to real data
- **Files touched:** `lib/data/scaffold.ts`, `app/api/generate/route.ts` (call scaffold after scenes),
  `lib/studio/useProjectPipeline.ts`, `components/studio/FrameColumns.tsx` + `components/studio/VideoEditor.tsx`
  (read real rows via the Realtime hook instead of mock state)
- **What ships:** after scenes are created, `scaffold.ts` uses Phase 2 `pipeline-math` to insert exactly `N`
  `Frame` rows (`frame_index` 1..N, `batch_key` `kf_0i`, status `blank`) and `N` `Clip` rows
  (`source_frame_index = clip_index`, default durations `reelSec/clipCount`, status `blank`); a
  `useProjectPipeline` hook subscribes to the project's `frames`/`clips` via Supabase Realtime; FrameColumns and
  VideoEditor render from these rows.
- **Definition of done:** generating scenes for `clipCount=4` yields exactly 4 `Frame` rows (`frame_index`
  1–4, `batch_key` kf_01..kf_04) and 4 `Clip` rows with `source_frame_index` 1–4 (`clip[i].source_frame_index
  === i`); `assertPipelineInvariants` passes; the Studio frame-column count equals `frames.length` and updates
  live via Realtime (no reload). Re-generating with a new clip count replaces the skeleton.
- **Dependencies:** Sub-phase 3; Phase 2 Sub-phase 4 (pipeline-math); Phase 3 (FrameColumns/VideoEditor components)

## Phase-level definition of done
A signed-in user creates a project, brainstorms in chat (real Claude replies, persisted), sets reel length +
clip count, clicks Generate, and sees a real saved script + `N` scenes; the pipeline scaffolds the correct
`N` frame / `N` clip skeleton (1:1:1 invariants hold) and the Studio renders it live from Supabase. **This is
M1's milestone DoD.**

## Out of scope
No keyframe **image** generation (M2 / Gemini Batch Nano Banana Pro), no clip **video** generation
(M3 / Seedance 2.0), no editor stitch/export (M4 / Remotion+FFmpeg / M5). Frames/clips are scaffolded as
`blank` placeholders only. No Trigger.dev tasks yet — M1's AI calls are fast route handlers; Trigger arrives
in M2 for the slow Gemini/fal jobs.

## Open questions
- Stream the brainstorm reply (SSE) or return whole? Lean: whole-message for M1 (simpler); add streaming later.
- Persist every brainstorm message or only the committed script + scenes? Lean: persist all (master-plan
  open question #2) — cheap and useful for context.

## Self-critique

**Product lens:** PASS. This phase *is* the M1 MVP from the brief: "a user creates a project, chats, sets
length+clips, and sees a real saved script and scenes." Every MVP capability traces to a sub-phase — brainstorm
(SP1/SP2), configure+script+scenes (SP3), and the 1:1:1 pipeline skeleton (SP4). Nothing exceeds the brief;
image/video generation is explicitly out of scope. The brief's generation-side riskiest assumption is still
correctly an M3 concern; what M1 *can* and *does* validate is that Claude produces usable scripts/scenes and
that the slot data-model scaffolds correctly — exercised in SP4's invariant DoD.

**Engineering lens:** PASS. All within stack (Next route handlers + Claude Agent SDK + Supabase). DoDs are
crisply checkable by a fresh-context agent (exact row counts, `source_frame_index === clip_index`, 401 on
unauth, Zod-reject on malformed output). SP1 is pure judgment + schemas and does **not** prematurely freeze an
HTTP contract — the API shape is decided in SP2/SP3 where it's used. SP2 (persist chat) and SP3 (generate
script/scenes) are distinct operations, not the same thing split. **Note:** SP3 and SP4 both edit
`app/api/generate/route.ts` — SP4 appends the scaffold call after SP3's scenes logic; marked as an explicit
in-phase dependency (SP4 depends on SP3) so `/run-phase` sequences them, not parallelizes.

**Risk lens:** PASS with one flagged shared file. **Shared file:** `app/api/generate/route.ts` (SP3 creates,
SP4 extends) and `Composer.tsx`/`FrameColumns.tsx`/`VideoEditor.tsx` (Phase 3 created, Phase 4 rebinds to real
data) — all handled by explicit ordered dependencies, never parallel edits. Test coverage: SP1 has a mocked
unit test; SP4's DoD is a strong data-integrity assertion (Rule 9 — fails if the 1:1:1 slot mapping is wrong).
**Reversibility:** SP4 deletes-and-replaces the frame/clip skeleton on re-generate — scoped to the active
project's `blank` rows only (no user media lost at M1 since none is generated yet); not destructive, but
`/run-phase` should confirm the replace is project-scoped. Painting-into-a-corner: SP4 needs SP3's scenes +
Phase 2 pipeline-math + Phase 3 components — all precede it; order holds.

**Irreversible sub-phases:** none (the SP4 skeleton replace is project-scoped and only touches blank rows).
