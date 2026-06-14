# Phase 5 — Sub-phase 1 execution report: Studio snapshot type + serializer

**Status:** SUCCESS
**Date:** 2026-06-14

## What was implemented
A pure `buildStudioSnapshot(input)` serializer that projects already-loaded Studio client
state into a compact, serializable `StudioSnapshot` for the chat agent, plus a matching Zod
boundary validator. No DOM/screenshot channel — the snapshot is the canonical projection of
the same state the right panel renders from (phase Design invariant).

### Files created / modified
- `lib/studio/snapshot.ts` (new) — `StudioSnapshot`, `StudioSnapshotSlot`, `StudioSelection`,
  `StudioPanel`, `StudioSnapshotInput` types; `SNAPSHOT_TEXT_CAP = 280`; pure
  `buildStudioSnapshot`.
- `lib/studio/snapshot.test.ts` (new) — 16 tests (faithfulness, truncation, empty/partial,
  purity, Zod boundary).
- `lib/ai/schemas.ts` (extended) — added `pipelineStatusSchema`, `studioPanelSchema`,
  `studioSelectionSchema`, `studioSnapshotSlotSchema`, `studioSnapshotSchema`, plus
  compile-time drift guards (`satisfies` + type-equality assertions). Existing exports
  untouched.

## Behaviour (per the plan)
- `slots[]`: one entry per slot `1..clipCount`, joined **by index** (order-independent) from
  scene[i] / frame[i] / clip[i]. Each slot: `slotIndex`, `sceneTitle`, truncated
  `sceneDescription`, `frameStatus`, `frameHasImage` (`imagePath != null`), truncated
  `framePrompt`, `clipStatus`, `clipDurationSec`.
- Missing row in a slot → defensible defaults (`sceneTitle: ""`, status `'blank'`,
  `frameHasImage: false`, prompt `""`, `clipDurationSec: 0`).
- Fully empty / pre-Generate project (no scenes, frames, clips) → **zero-slot** snapshot
  (`slots: []`), not a throw.
- Truncation: text over `SNAPSHOT_TEXT_CAP` (280) is cut and `…` appended.
- Pure: no I/O, no DOM, no `Date.now()`, no input mutation. Does not call hooks.

## Divergences from plan (and why)
1. **`reelSec` is a number passed in, not parsed inside.** The store holds `reelLen` as a
   label string (`"60s"`). To keep the serializer pure and decoupled, `StudioSnapshotInput`
   takes `reelSec: number`; SP3 parses the store label before calling. (Plan said the
   serializer reads already-loaded client state — parsing a label is the caller's job.)
2. **Selection shape is defined here, not imported.** No formal selection state exists in
   `useStudioState` yet (panel/slot selection is currently local component state in
   `FrameColumns` / `VideoEditor`). Per the plan, SP3 lifts selection into the store and
   builds `StudioSnapshotInput.selection`. I defined `StudioSelection` (`activePanel` ∈
   `chat|frames|editor`, plus three nullable 1-based indices) as the contract SP3 must fill.
3. **Schema does not enforce `slots.length === clipCount`.** Intentional: the snapshot is a
   *client-supplied advisory* payload; the count invariant is code-enforced in the serializer
   (Rule 5). Over-constraining the boundary validator would reject legitimate zero-slot
   snapshots and duplicate logic already owned by code. The schema validates shape + status
   validity only, which is exactly what SP3's API gate needs.

## Review findings + fixes
- Purity: verified, asserted by a test (no mutation, deterministic). No issue.
- `any`: none. Two type-level `as` casts exist solely as compile-time drift guards
  (assigned to `void`-discarded consts), each with a `// Reason:` comment. Acceptable.
- Enum/type drift: guarded at compile time (`satisfies` exhaustiveness + bidirectional
  type-equality between `StudioSnapshot` and `z.infer<typeof studioSnapshotSchema>`), so a
  future field/status drift fails `tsc` rather than silently diverging.
- No critical/high/medium issues required fixing.

## Validation (exact commands + results)
- `npx tsc --noEmit` → **PASS** (exit 0).
- `npx vitest run lib/studio/snapshot.test.ts lib/ai/ai.test.ts` → **PASS** (2 files, 25
  tests passed; 16 new snapshot tests + 9 existing ai tests still green).
- `npx biome lint lib/studio/snapshot.ts lib/studio/snapshot.test.ts lib/ai/schemas.ts` →
  **PASS** (3 files checked, no errors, exit 0).

## Definition of done: PASS
- `slots.length === clipCount` for a populated project — covered.
- Selected indices in output match input selection — covered (`.toEqual(selection)`).
- Empty project → zero-slot snapshot, not a throw — covered.
- Over-long descriptions/prompts truncated to cap (with ellipsis) — covered.
- Zod schema accepts a valid snapshot and **rejects** a slot whose `frameStatus` (and
  `clipStatus`) is not a `PipelineStatus` — covered.
- Tests encode WHY (Rule 9): faithfulness to the rendered screen + status validity, not just
  shape. Rule 12: no check skipped; all green before declaring success.

## Concerns for the orchestrator (downstream SP2/SP3)
**The serializer's expected input shape (`StudioSnapshotInput`) — SP3 must build this from
the live hooks:**
```ts
interface StudioSnapshotInput {
  activeProjectId: string;          // useStudioState().activeProjectId
  reelSec: number;                  // parse useStudioState().reelLen ("60s" -> 60)
  clipCount: number;                // useStudioState().clipCount
  selection: StudioSelection;       // SP3 must lift selection into the store (see below)
  scenes: readonly Scene[];         // useStudioState().scenes
  frames: readonly Frame[];         // useProjectPipeline().frames
  clips: readonly Clip[];           // useProjectPipeline().clips
}
interface StudioSelection {
  activePanel: "chat" | "frames" | "editor" | null;
  selectedSceneIndex: number | null;  // 1-based
  selectedFrameIndex: number | null;  // 1-based
  selectedClipIndex: number | null;   // 1-based
}
```
- **Selection state does not exist in the store yet.** SP3's listed file
  `lib/studio/useStudioState.ts` must add the selection + a `reelSec` accessor (or SP3 parses
  `reelLen`). Currently selection lives as local state in `FrameColumns`/`VideoEditor`; SP3
  needs to lift it.
- **`reelLen` is a label string** (`"60s"`), not a number — SP3 must parse it to `reelSec`.
- **`useProjectPipeline` returns empty rows for a mock (non-uuid) project.** A brand-new
  session's active project is a Phase-3 mock id, so `frames`/`clips` are `[]` and the
  snapshot is correctly zero-slot. This is the graceful-degrade path SP3 relies on.
- **Schema is advisory-only.** SP3 must still enforce `snapshot.activeProjectId ===
  request.projectId` and treat slot facts as a hint (RLS remains the gate) — the schema does
  not and should not check ownership.
- **Exports added to `lib/ai/schemas.ts`:** `studioSnapshotSchema` (the one SP3 validates
  with), plus `pipelineStatusSchema`, `studioPanelSchema`, `studioSelectionSchema`,
  `studioSnapshotSlotSchema`.

## Return summary
1. **STATUS:** SUCCESS
2. **Files touched:** `lib/studio/snapshot.ts`, `lib/studio/snapshot.test.ts`,
   `lib/ai/schemas.ts`
3. **Validation:** PASS — tsc 0, vitest 25/25, biome 0 errors
4. **Definition of done:** PASS
5. **Concerns:** serializer input shape documented above; SP3 must lift selection into the
   store, parse `reelLen`→`reelSec`, enforce `projectId` match, and keep the snapshot advisory.
