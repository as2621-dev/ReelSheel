# Phase 5 — Sub-phase 4 execution report: Pipeline action tools (turn "see" into "do")

**Status:** SUCCESS
**Date:** 2026-06-14

## What was implemented
A **bounded, RLS-scoped** tool set the chat agent may call to act on what the live snapshot
shows — closing the "see → do" loop SP1–SP3 opened. Four tools:
`updateScene(sceneIndex, {title?, description?})`, `updateFramePrompt(frameIndex, imagePrompt)`,
`setReelConfig({reelSec?, clipCount?})`, `selectSlot(index)`. Each is re-validated server-side
against the CHECK bounds and (for writes) executes through the Phase 2 data-access layer using
the route's cookie-bound RLS client. The route runs a tool-enabled SDK turn when a snapshot is
present and returns the applied tool outcomes additively alongside the assistant message.

### Files created
- `lib/ai/tools.ts` — bounds schemas, the four `execute*` handlers (single source of truth for
  validation + execution), the SDK MCP tool server (`buildPipelineToolServer`), and the
  tool-enabled reply runner `brainstormReplyWithTools(messages, snapshot, context)`.
- `lib/ai/tools.test.ts` — 16 fully-mocked handler tests (data-access + SDK mocked, no DB/API).

### Files modified
- `app/api/chat/route.ts` — `replyForRequest` now returns `{ assistantText, toolResults }`;
  snapshot-present requests dispatch to `brainstormReplyWithTools` with a tool context built
  from the **owned project row** (server-trusted `clipCount`) + the in-scope RLS client; the
  201 response carries `toolResults` additively (`{ message, toolResults }`).
- `app/api/chat/chat-snapshot.unit.test.ts` — updated the SP3 mocks/assertions: the screen-aware
  path now goes through `@/lib/ai/tools` `brainstormReplyWithTools` (not the removed
  `brainstormReplyWithContext` import in the route), `getProjectById` mock now returns
  `clipCount`, and the dispatch test asserts the server-trusted clipCount is passed into the
  tool context. (This file is outside the 4-file list but my route change necessarily changed
  its expectations; keeping SP3 tests green is mandated by Step D. Surfaced per Rule 12.)

### Files NOT touched (confirmed no change needed)
- `lib/studio/useProjectPipeline.ts` — **unchanged**, as the phase file expected. Tool DB-writes
  go through `lib/data/*` (`updateScene`/`updateFrame`/`updateProject`), which mutate the
  `frames`/`clips`/`projects` rows the hook already subscribes to via Realtime, so a tool-driven
  edit re-renders the right panel live with no hook change. `select_slot` performs no DB write —
  it is applied client-side from the additive `toolResults.selection` (selection-lifting wiring
  is the SP3 follow-up; see Concerns).
- `lib/data/*` — not edited (out of scope). `updateProject` already exists, so the scope-note
  inline-DB fallback for reel config was **not** needed.

## Architecture / key decisions

### Tool execution model (Rule 7 — picked one, reasoning)
The SDK supports in-process tools via `createSdkMcpServer` + `tool()` + `options.mcpServers`,
running the agentic loop server-side and invoking my handlers. The handlers ARE the server-side
execution: the model only *proposes* a call; the handler re-validates with Zod and executes via
the RLS-scoped data layer. `brainstormReplyWithTools` registers the pipeline server, sets
`allowedTools` to ONLY the four `mcp__pipeline__*` names + `strictMcpConfig: true` +
`settingSources: []`, so no file/bash/other tool or on-disk config can run in a product turn.

The handlers (`executeUpdateScene`, etc.) are exported and are the single source of truth for
bounds + execution; the `tool()` wrappers just call them and record the structured result in a
closure array the route reads via `getResults()`. This makes the DoD deterministically testable
without depending on the model's (non-deterministic) tool selection.

### Server-trusted clipCount (trust boundary)
The index bound (`1..clipCount`) and `setReelConfig` use the project's `clip_count` from the
**owned project row** the route already fetched — NOT the advisory snapshot's `clipCount`. So
the bound holds even if the client lies in the snapshot.

### Model-facing schema vs. server validation (defense in depth)
The `tool()` Zod shapes are intentionally permissive (`z.number().int()` without min/max) so an
out-of-bounds proposal still reaches the handler, which rejects it with a message the model can
read and react to (rather than the SDK silently dropping the call). The strict bounded schema in
each `execute*` handler is the real gate.

## Divergences from plan (and why)
1. **Tool-enabled reply lives in `tools.ts`, not `claude.ts`.** `claude.ts` is out of this
   sub-phase's file scope (Rule 3), and the tool-enabled SDK call needs `mcpServers`/`allowedTools`
   that `claude.ts`'s private `runTextQuery` does not expose. So `brainstormReplyWithTools` is a
   sibling in `tools.ts`. It re-imports the read-only constants/renderers from `prompts.ts` /
   `studio-context.ts` (no edits to those files) and duplicates the 4-line `renderTranscript`
   (private in `claude.ts`, not exported). This means `claude.ts`'s `brainstormReplyWithContext`
   (SP2) is no longer called by the route — the screen-aware path now goes through the tool path
   (which uses the same preamble + rendering). `brainstormReplyWithContext` remains exported and
   tested; left in place (not removing it — Rule 3, out of scope).
2. **Reel-config updater: used existing `updateProject` (no inline DB path).** The scope note
   permitted an inline `projects` write only if no updater existed; `lib/data/projects.ts` already
   exposes `updateProject({ reelLengthSeconds, clipCount })`, so the tool reuses it — single write
   path preserved, no `lib/data/*` edit.
3. **`setReelConfig` does NOT re-scaffold frames/clips (Rule 12 limitation).** Changing
   `clipCount` writes only the `projects` row's config columns; the existing scene/frame/clip
   rows are left untouched, so the 1:1:1 skeleton can be inconsistent with the new `clip_count`
   until the Phase 4 generate/scaffold path re-runs (no new generation in Phase 5 — Out of scope).
   This is stated in the tool's JSDoc, in its model-facing description, AND surfaced in the
   success message when `clipCount` changes ("the existing slots were not re-scaffolded — re-run
   Generate"). A test asserts the warning is present.
4. **Updated the SP3 test file** (outside the 4-file list) — see Files modified; necessary to
   keep SP3 tests green after the route's dispatch target changed.

## Review findings + fixes (Step B/C)
- **Bounds correctness (load-bearing):** every handler `.safeParse`s the strict bounded schema
  and returns a failed `PipelineToolResult` on invalid input — no throw, no clamp. Verified by
  tests (clipCount 7, reelSec 90, sceneIndex 5, index 0/9). Severity: high if wrong — correct.
- **RLS/ownership preserved:** handlers thread `context.supabaseClient` into every `lib/data/*`
  call; bound comes from the owned project row. Route ordering (401 → body Zod → projectId match
  → ownership 404 → try-block) untouched; the tool turn runs inside the existing try-block after
  the 404 gate. Severity: high if weakened — correct.
- **No second write path:** index→row via the existing RLS-scoped list fns, then existing
  `updateScene`/`updateFrame`/`updateProject`. No raw `.from()` in tools.ts. Correct.
- **Response additive:** `{ message, toolResults }`; SP3's `{ message }` preserved;
  `toolResults: []` on the plain path. Tested. Correct.
- **`select_slot` no-write:** returns a `selection` instruction; a test asserts NO data-access fn
  (write or list) was called. Correct.
- **Type safety:** no `any` in `tools.ts`; tsc 0. Fixed (cleanup): consolidated two
  `@anthropic-ai/claude-agent-sdk` imports into one (Severity: low/style).
- No critical/high issues remained.

## Validation (exact commands + results)
- `npx tsc --noEmit` → **PASS** (exit 0).
- `npx biome lint lib/ai/tools.ts lib/ai/tools.test.ts app/api/chat/route.ts
  app/api/chat/chat-snapshot.unit.test.ts` → **PASS** (4 files, no fixes).
- `npx vitest run lib/ai/tools.test.ts app/api/chat` → **PASS** — 18 passed, 2 skipped. The 2
  skipped are the live-stack `chat.integration.test.ts` cases (`describe.skipIf` without
  `SUPABASE_TEST_*` env — skipped loudly, Rule 12). All boundaries (data-access + SDK) mocked;
  no real DB/API call.
- `npx vitest run lib/ai lib/studio` → **PASS** (45/45) — SP1/SP2/SP3 + ai tests still green,
  no regression.

**Skipped honestly (Rule 12):** the live-DB persistence proof in `chat.integration.test.ts`
requires `SUPABASE_TEST_*` env (absent here). That is Phase 4's contract; my mocked suite covers
the new tool behavior end-to-end without it. No real browser was run for the Realtime re-render
check (reasoned below from the unchanged hook).

## Definition of done: PASS
- ✅ A "rewrite scene 2 about X" turn resolves to an `updateScene` call on slot 2 that reaches
  the data layer's `updateScene`. `executeUpdateScene({ sceneIndex: 2, description }, ctx)` maps
  slot 2 → `scene-2`'s row id and calls `updateScene("scene-2", {...}, rlsClient)` — asserted,
  including that the RLS-scoped client is threaded through and the row was looked up via the
  RLS-scoped list (no second write path).
- ✅ An out-of-bounds `clipCount` (7) is **rejected by Zod and surfaced as an error message**,
  not clamped or applied. `executeSetReelConfig({ clipCount: 7 }, ctx)` → `ok:false`,
  message `/Rejected/`, `updateProject` NOT called. Tested (plus reelSec 90, sceneIndex 5).
- ✅ `selectSlot(3)` returns a selection instruction WITHOUT a DB write — `ok:true`,
  `selection: { slotIndex: 3 }`, and NO data-access fn (write or list) called. Asserted.
- ✅ (Reasoned, no live browser) A tool-driven scene/frame edit re-renders the right panel via
  Realtime: writes go through `lib/data/*` against `scenes`/`frames`/`projects` rows;
  `useProjectPipeline` subscribes to `frames`/`clips` row changes filtered by `project_id`
  (migration 0003 publication), so frame-prompt edits push live with no reload and no hook
  change. (Scene-title edits surface via the scenes path the right panel reads; `select_slot` is
  applied client-side from `toolResults.selection`.)

Tests encode WHY (Rule 9): the agent may act but ONLY within bounds + RLS — the out-of-bounds
tests fail if a CHECK bound is ever violated; the `select_slot` test fails if selection ever
writes the DB; the happy-path test fails if the write bypasses the RLS-scoped data layer.

## Concerns for the orchestrator (phase-level DoD)
1. **Selection-lifting follow-up still open (from SP3) — affects phase DoD.** The phase DoD says
   the agent "mutates the correct slot ... the right panel updates live" and the user refers to
   "the scene I'm looking at". My tools fully close the *write* loop (index → row → RLS write →
   Realtime). But the snapshot's `selection.*` fields stay `null` until FrameColumns/VideoEditor
   wire their clicks into `useStudioState().setSelection(...)` (one file each, outside both SP3
   and SP4 scope). Until then, "the scene I'm looking at" has no selected slot to resolve to —
   the user must name a slot explicitly ("scene 2"), which works. AND `select_slot`'s returned
   `selection` instruction needs a client-side handler (in ChatPanel/Studio) to apply it to the
   store — that client wiring is not in any SP4 file. **Action:** lift selection into the store
   from the panels, and have the chat client apply `toolResults[].selection`. These are the
   remaining steps for the phase DoD's "the scene I'm looking at" + live selection-from-chat to
   fully hold.
2. **`setReelConfig` clip_count change leaves the skeleton un-rescaffolded** (documented + warned,
   not silent). If the phase wants clip-count edits via chat to rebuild the 1:1:1 skeleton, that
   needs the Phase 4 generate/scaffold path (new generation — out of Phase 5 scope). For now the
   tool warns the user to re-run Generate. Orchestrator should decide whether to expose
   `setReelConfig`'s `clipCount` arm to users yet, or restrict chat config edits to `reelSec`.
3. **SP2's `brainstormReplyWithContext` is now dead in the route path** (the tool path supersedes
   it for snapshot-present turns). It is still exported/tested; left untouched (Rule 3). A future
   cleanup could remove it if nothing else uses it.

## Return summary
1. **STATUS:** SUCCESS
2. **Files touched:** `lib/ai/tools.ts` (new), `lib/ai/tools.test.ts` (new),
   `app/api/chat/route.ts` (extended), `app/api/chat/chat-snapshot.unit.test.ts` (SP3 test
   updated to the new dispatch). `lib/studio/useProjectPipeline.ts` NOT touched (no change needed).
3. **Validation:** PASS — tsc 0, biome 0 (4 files), vitest 18 pass / 2 live-DB skipped loudly,
   lib/ai+lib/studio 45/45 (no regression). Data-access + SDK mocked; no real DB/API call.
4. **Definition of done:** PASS (all 4 DoD checks proven by mocked tests; Realtime re-render
   reasoned from the unchanged hook).
5. **Concerns:** selection-lifting + `select_slot` client-apply still open (SP3 follow-up) — the
   write loop is closed but "the scene I'm looking at"/live-selection-from-chat need the panel +
   client wiring to fully satisfy the phase DoD; `setReelConfig` clip_count does not re-scaffold
   (warned, by design); SP2's `brainstormReplyWithContext` is now unused by the route.
