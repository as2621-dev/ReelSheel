# Phase 5 — Sub-phase 2 execution report: Context assembly + token-bounded prompt

**Status:** SUCCESS
**Date:** 2026-06-14

## What was implemented
A deterministic, token-bounded renderer that flattens the SP1 `StudioSnapshot` into a compact
text block the chat model reads as "here is what the user can see right now", plus a
screen-aware brainstorm path that injects that block ahead of the conversation. The Agent SDK
call path, auth precedence, and model id are reused unchanged from Phase 4's `brainstormReply`.

### Files created / modified
- `lib/ai/studio-context.ts` (new) — `renderStudioContext(snapshot) -> string` +
  `STUDIO_CONTEXT_MAX_CHARS = 6000` (char proxy for tokens, ~4 chars/token ≈ 1500 tokens,
  documented in a `// Reason:` comment). Selected slot called out (`<- SELECTED`), per-slot
  full one-liners (title, `frameStatus`/`clipStatus`, `frameHasImage`, `clipDurationSec`,
  truncated scene/prompt), reel config line, and a "no pipeline yet" line for empty snapshots.
- `lib/ai/studio-context.test.ts` (new) — 8 tests (SDK mocked).
- `lib/ai/prompts.ts` (extended) — added `STUDIO_CONTEXT_PREAMBLE`. Existing exports untouched.
- `lib/ai/claude.ts` (extended) — added `brainstormReplyWithContext(messages, snapshot)`;
  extracted a private `renderTranscript` shared with `brainstormReply` (DRY). `brainstormReply`
  signature/behavior unchanged.

## Behaviour (per the plan)
- **Selection call-out:** the selected slot index is derived from
  `selectedSceneIndex ?? selectedFrameIndex ?? selectedClipIndex`; that slot renders with a
  `<- SELECTED` marker and is **never** summarized.
- **Token budget guard (Rule 6):** all slots render full-fidelity first; if the assembled
  block exceeds `STUDIO_CONTEXT_MAX_CHARS`, slots **furthest from the selection** are collapsed
  to terse status-only summaries (`[summarized]`) one at a time until under cap. With no
  selection, the fallback order summarizes **latest slots first** (keeps earliest full).
- **No silent drop (Rule 12):** summarized slots still render their index + statuses; when any
  slot is summarized, a structured `logger.warn("studio_context_truncated", {...})` fires with
  `totalSlots`, `summarizedSlots`, `selectedSlotIndex`, `renderedChars`, `maxChars`,
  `fix_suggestion`.
- **Empty snapshot:** `slots: []` renders header + reel config + selection + a
  "Pipeline: none yet" line — valid, not a throw.
- **Determinism:** pure except the single truncation log; same input → same output (tested).

## Divergences from plan (and why)
1. **Truncation log uses `logger.warn`, not a custom level.** The shared logger has no
   dedicated level for this; `warn` matches the existing `*_retrying` truncation-adjacent logs
   in `claude.ts`. The event name (`studio_context_truncated`) is exactly as specified.
2. **Selected-slot index is derived, not a single field.** SP1's `StudioSelection` carries
   three nullable indices (scene/frame/clip), all the same 1-based slot in the 1:1:1 model. I
   resolve them in precedence order rather than requiring SP3 to pass a separate field.

## Review findings + fixes
- **Over-budget-after-full-summarization edge:** if every non-selected slot is summarized and
  the block is *still* over cap (e.g. a pathologically huge selected slot), the function
  returns slightly over cap and still logs. With upstream `SNAPSHOT_TEXT_CAP = 280` and a
  6000-char budget, a single selected slot is ~700 chars, so this can't happen for realistic
  inputs; the oversized test (40 long slots) confirms below-cap. Severity: low. Left as-is —
  forcing the selected slot to summarize would violate the plan's "keep selected full-fidelity"
  invariant; failing loud via the log is the correct Rule 12 behavior.
- **Type safety:** no `any`. The only casts are `"failed" as PipelineStatus` in test fixtures
  (string-literal narrowing for readability). No issues.
- No critical/high/medium issues required fixing.

## Validation (exact commands + results)
- `npx tsc --noEmit` → **PASS** (exit 0).
- `npx biome lint lib/ai/studio-context.ts lib/ai/studio-context.test.ts lib/ai/prompts.ts lib/ai/claude.ts`
  → **PASS** (4 files checked, no errors).
- `npx vitest run lib/ai/studio-context.test.ts lib/ai/ai.test.ts` → **PASS** (2 files, 17
  tests; 8 new context tests + 9 existing ai tests still green). SDK fully mocked — no real
  SDK/API call.

## Definition of done: PASS
- Test (SDK mocked) proves the rendered context **names the selected slot** (`Slot 3 <- SELECTED`,
  `Selection: slot 3`) and **reflects a `failed` frame status** (`/Slot 3 <- SELECTED.*frame=failed/`).
- Oversized snapshot (40 long slots) is truncated **below the cap** AND emits
  `studio_context_truncated` (asserted via `vi.spyOn(logger, "warn")`).
- Empty snapshot renders a valid "no pipeline yet" context.
- `brainstormReplyWithContext` test asserts the screen block reaches the SDK prompt (selected
  slot + transcript present in `mockQuery.mock.calls[0][0].prompt`). No real SDK/API call.
- Tests encode WHY (Rule 9): right slot + right statuses must be visible; oversize must never
  silently drop. Rule 12: no check skipped; all green before declaring success.

## Concerns for the orchestrator (SP3 wiring)
- **Public signature SP3 calls:**
  `brainstormReplyWithContext(messages: BrainstormMessage[], snapshot: StudioSnapshot): Promise<string>`
  (exported from `lib/ai/claude.ts`). `BrainstormMessage` and `StudioSnapshot` are the existing
  SP1/Phase-4 types.
- **Prompt constant name:** `STUDIO_CONTEXT_PREAMBLE` (exported from `lib/ai/prompts.ts`) —
  already wired internally; SP3 does not need to pass it.
- **Advisory-only contract holds here too:** `renderStudioContext` trusts the snapshot as the
  user's view; SP3 must still enforce `snapshot.activeProjectId === request.projectId` and keep
  RLS as the authorization gate (the renderer/preamble do not check ownership).
- **No streaming:** inherits Phase 4's whole-message reply (per phase Out-of-scope).

## Return summary
1. **STATUS:** SUCCESS
2. **Files touched:** `lib/ai/studio-context.ts`, `lib/ai/studio-context.test.ts`,
   `lib/ai/prompts.ts`, `lib/ai/claude.ts`
3. **Validation:** PASS — tsc 0, biome 0 errors (4 files), vitest 17/17
4. **Definition of done:** PASS
5. **Concerns:** SP3 calls
   `brainstormReplyWithContext(messages, snapshot)`; prompt constant is
   `STUDIO_CONTEXT_PREAMBLE`; snapshot stays advisory (SP3 enforces projectId match + RLS).
