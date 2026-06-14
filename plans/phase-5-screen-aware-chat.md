# Phase 5: Screen-Aware Chat (Studio Context + Pipeline Tools)

**Milestone:** M1+ — Studio shell + chat→script (enhancement on top of M1's chat loop)
**Status:** Not started
**Estimated effort:** M

## Goal
Every chat turn is **grounded in what the user is currently looking at**. When the user prompts, the request
carries a structured snapshot of the live Studio screen — active project, reel config, the current
selection, and a compact per-slot summary of the pipeline (scene titles, frame statuses + prompts, clip
durations + statuses) — so Claude answers about *this* reel in *this* state, not in the abstract. Then the
agent can **act on what it sees** via a bounded tool set (edit a scene/frame prompt, change reel config,
change selection), with every mutation flowing through the Phase 2 data-access layer (RLS-scoped) and the
right panel updating live via Realtime.

**Design invariant (Rule 7):** the chat "sees the screen" by receiving the **same state the right panel
renders from** (the `useStudioState` / `useProjectPipeline` hooks), serialized to a typed snapshot — *never*
by reading the DOM or sending a screenshot. The snapshot is the canonical projection, so it is faithful to
the screen by construction. Chrome DevTools stays a dev-time debugging tool (`/debug`), not a product
mechanism.

## Sub-phases

### Sub-phase 1: Studio snapshot type + serializer
- **Files touched:** `lib/studio/snapshot.ts`, `lib/studio/snapshot.test.ts`, `lib/ai/schemas.ts` (add the
  snapshot Zod schema)
- **What ships:** a `StudioSnapshot` type and a **pure** `buildStudioSnapshot(state)` serializer that turns the
  current client state into a compact, serializable view-state: `activeProjectId`, reel config
  (`reelSec`, `clipCount`), `selection` (active panel/tab + selected `sceneIndex` / `frameIndex` / `clipIndex`,
  any of which may be null), and a `slots[]` array (one entry per `1..clipCount`) carrying per-slot
  `sceneTitle`, a truncated `sceneDescription`, `frameStatus`, `frameHasImage`, a truncated `framePrompt`,
  `clipStatus`, and `clipDurationSec`. A matching Zod schema in `lib/ai/schemas.ts` validates the shape at the
  API boundary. The serializer reads only already-loaded client state — no new fetches, no DOM access.
- **Definition of done:** `npm test` proves `buildStudioSnapshot` is pure and faithful — `slots.length ===
  clipCount`, the selected indices match the input selection, an empty/pre-Generate project yields a
  zero-slot snapshot (not a throw), and over-long descriptions/prompts are truncated to the cap. The Zod
  schema accepts a valid snapshot and rejects a slot whose `frameStatus` is not a `PipelineStatus`.
- **Dependencies:** Phase 3 (the studio state hooks / selection state exist); Phase 2 (`PipelineStatus`, slot
  types)

### Sub-phase 2: Context assembly + token-bounded prompt
- **Files touched:** `lib/ai/studio-context.ts`, `lib/ai/studio-context.test.ts`, `lib/ai/prompts.ts`
  (add the screen-context preamble), `lib/ai/claude.ts` (add `brainstormReplyWithContext`)
- **What ships:** `renderStudioContext(snapshot) -> string` — a deterministic, compact rendering of the
  snapshot the model reads as "here is what the user can see right now" (selected slot called out, per-slot
  one-liners, statuses, reel config). A **token budget guard** (Rule 6): the rendered block is capped; when
  the snapshot would exceed the cap, slots furthest from the selection are summarized first and the
  truncation is logged (`studio_context_truncated`, structured) — never silently dropped (Rule 12). A new
  prompt constant frames the model's awareness and its limits. `brainstormReplyWithContext(messages,
  snapshot)` injects the rendered context ahead of the conversation and otherwise reuses Phase 4's
  `brainstormReply` path.
- **Definition of done:** `npm test` (Agent SDK **mocked**) proves the rendered context names the selected
  slot and reflects a `failed` frame status placed in the snapshot; a deliberately oversized snapshot is
  truncated below the cap **and** emits the `studio_context_truncated` log; an empty snapshot renders a valid
  "no pipeline yet" context. No real SDK/API call in tests.
- **Dependencies:** Sub-phase 1; Phase 4 Sub-phase 1 (`lib/ai/claude.ts`, `prompts.ts`, `schemas.ts` exist)

### Sub-phase 3: Wire the snapshot through the chat API + client
- **Files touched:** `app/api/chat/route.ts` (accept + validate the snapshot), `components/studio/ChatPanel.tsx`
  (build + send the live snapshot on every send), `lib/studio/useStudioState.ts` (expose the selection/config
  needed by `buildStudioSnapshot`)
- **What ships:** `POST /api/chat` accepts `{ projectId, body, snapshot }`, validates `snapshot` with the
  Zod schema from SP1, and calls `brainstormReplyWithContext`. The snapshot is **advisory context only** — its
  `projectId` must equal the request `projectId` (mismatch → 400, `ErrorResponse` shape) and slot facts are
  treated as a hint, never as an authorization source (RLS remains the gate). ChatPanel builds the snapshot
  from current state at send-time and includes it with every message.
- **Definition of done:** posting a chat whose snapshot marks frame 3 `failed` produces an assembled context
  (asserted via a unit test on the route's context builder) that mentions frame 3 failed; a snapshot whose
  `projectId` ≠ the request `projectId` returns 400; a request with **no** snapshot still succeeds with an
  empty-context reply (graceful degrade); unauthenticated requests still 401.
- **Dependencies:** Sub-phase 2; Phase 4 Sub-phase 2 (`/api/chat`, `ChatPanel` exist)

### Sub-phase 4: Pipeline action tools (turn "see" into "do")
- **Files touched:** `lib/ai/tools.ts`, `lib/ai/tools.test.ts`, `app/api/chat/route.ts` (register + execute
  tool calls), `lib/studio/useProjectPipeline.ts` (no change beyond confirming Realtime reflects tool writes)
- **What ships:** a **bounded** tool set the agent may call to act on what the snapshot shows —
  `updateScene(sceneIndex, { title?, description? })`, `updateFramePrompt(frameIndex, imagePrompt)`,
  `setReelConfig({ reelSec?, clipCount? })`, and `selectSlot(index)`. Each tool input is Zod-validated against
  the CHECK bounds (`clipCount` 2–6, `reelSec` 10–60, indices in `1..clipCount`) and executes via the Phase 2
  data-access layer using the cookie-bound (RLS-scoped) server client — the agent can only ever touch the
  caller's own project. Tool results return to the client; the right panel updates live via the Phase 4
  Realtime hook (no reload). `selectSlot` returns a selection instruction the client applies (no DB write).
- **Definition of done:** `npm test` (data-access + SDK **mocked**) proves a "rewrite scene 2 about X" turn
  resolves to an `updateScene` call on slot 2 that hits `updateScene` in the data layer; an out-of-bounds
  `clipCount` (e.g. 7) is **rejected by Zod and surfaced as an error message**, not silently clamped or
  applied (Rule 12); `selectSlot(3)` returns a selection instruction without a DB write. A manual check
  confirms a tool-driven scene edit re-renders the right panel via Realtime.
- **Dependencies:** Sub-phase 3; Phase 2 (data-access CRUD); Phase 4 Sub-phase 4 (`useProjectPipeline` Realtime)

## Phase-level definition of done
A signed-in user, mid-project, types a prompt referring to "the scene I'm looking at" / "frame 3 / make it
shorter"; the request carries a faithful snapshot of the current screen; Claude's reply is grounded in that
exact state; and when the user asks for a change, the agent calls a bounded, RLS-scoped tool that mutates the
correct slot and the right panel updates live — with out-of-bounds requests failing loudly, oversized context
truncated-and-logged, and a missing snapshot degrading gracefully to a normal reply.

## Out of scope
No screenshot/vision input and no DOM scraping (the snapshot is the only screen channel). No new pipeline
*generation* (images/video remain M2/M3). No streaming of the reply (still whole-message; inherit Phase 4's
lean). No multi-step agent autonomy / chained tool plans beyond a single turn's tool calls. No new entities or
schema changes — Phase 5 reads and edits the existing 1:1:1 model only.

## Open questions
- **SP4 scope toggle.** Ship the action/tools layer now, or land SP1–SP3 (screen-aware *reading*) first and
  defer SP4 to its own pass? The plan includes SP4 because you agreed chat should both *see* and *do*; it is
  cleanly separable if you want a read-only first cut. **Lean: include SP4** — "see" without "do" invites the
  user to ask for changes the chat then can't make.
- **Snapshot freshness.** Build the snapshot purely at send-time (simplest, chosen) vs. also attaching a
  monotonically-increasing view-version so the server can detect a stale snapshot. **Lean: send-time only for
  this phase**; revisit if races appear.
- **Truncation policy.** Distance-from-selection summarization (chosen) vs. a hard slot cap. **Lean:
  distance-based** — keeps the slot the user is actually looking at full-fidelity.

## Self-critique

**Product lens:** PASS. The phase delivers exactly the stated ask — "every time I prompt, it has access to
whatever is on the screen" — and stops there. SP1–SP3 are the literal requirement (the screen travels with
every prompt); SP4 is the natural completion (acting on what it sees) and is explicitly toggleable so the
phase can't over-deliver against the brief. Nothing here pulls M2/M3 generation forward.

**Engineering lens:** PASS. All within stack (Next route handler + Claude Agent SDK + Supabase + Zod). The
snapshot is a **pure serializer of existing client state**, so it can't desync from the panel and is trivially
unit-testable. DoDs are fresh-context-checkable: `slots.length === clipCount`, selected-index fidelity,
truncation-below-cap + log emission, 400 on projectId mismatch, Zod-reject on out-of-bounds clipCount. The
token guard (Rule 6) is built in, not bolted on. **Reuse:** SP4 routes every mutation through the Phase 2
data-access functions — no second write path, RLS stays the single gate.

**Risk lens:** PASS with two flags. (1) **Shared file** `app/api/chat/route.ts` is edited by SP3 (accept
snapshot) then SP4 (execute tools) — sequential in-phase dependency, never parallel; `/run-phase` must order
SP3→SP4. (2) **Trust boundary:** the snapshot is client-supplied and therefore *advisory* — it must never be
treated as authorization (enforced: projectId must match, RLS gates every read/write, tool inputs re-validated
server-side). **Hard prerequisite:** Phases 3 and 4 are not yet started; Phase 5's integration points
(`ChatPanel`, `/api/chat`, the studio state + Realtime hooks) are created there. Phase 5 must run **after**
Phase 4 completes M1. Test coverage encodes intent (Rule 9): the out-of-bounds-clipCount test fails if the
agent is ever allowed to violate the CHECK bounds; the truncation test fails if context is silently dropped.

**Irreversible sub-phases:** none (all edits are project-scoped row updates on the caller's own data; no
destructive or schema-changing operations).
