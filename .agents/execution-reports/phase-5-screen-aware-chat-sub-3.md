# Phase 5 — Sub-phase 3 execution report: Wire the snapshot through the chat API + client

**Status:** SUCCESS
**Date:** 2026-06-14

## What was implemented
The live Studio snapshot now travels with every chat send and grounds the reply, with the
snapshot enforced as **advisory context only** at the API boundary. ChatPanel builds the
snapshot from the same hooks the right panel renders from (Design invariant — no DOM /
screenshot), the route validates it with SP1's Zod schema and a projectId trust check, and
dispatches to SP2's `brainstormReplyWithContext` (or degrades to plain `brainstormReply`).

### Files modified (only the 3 in scope — Rule 3)
- `app/api/chat/route.ts` — accept + validate `snapshot` on POST, enforce the trust boundary,
  dispatch the reply path.
- `components/studio/ChatPanel.tsx` — build the snapshot at send-time and include it in the POST.
- `lib/studio/useStudioState.ts` — add the `selection` slice + setters + `parseReelLenToSeconds`.

### Files created
- `app/api/chat/chat-snapshot.unit.test.ts` — fully-mocked SP3 dispatch tests (no live
  DB / no real SDK). New test file: the existing `chat.integration.test.ts` is a *live-stack*
  harness (skips without `SUPABASE_TEST_*` env), so the new mocked-boundary behavior could not
  be added there without a live DB; this isolates the SP3 logic per the task's mock mandate.
  Surfaced here per Rule 12 (this file is outside the listed 3, but is the test artifact the
  task's Step D requires; it touches no product code).

## Implementation detail

### `route.ts` — current POST structure after my changes (for SP4)
Order of checks in `POST` (SP4 must preserve this ordering):
1. `createSupabaseServerClient()` + `auth.getUser()` → **401** if no user (Phase 4, unchanged).
2. `chatPostBodySchema.parse(rawBody)` → **400 `invalid_request_body`** on failure. The schema
   now includes `snapshot: studioSnapshotSchema.optional()`, so a **malformed** snapshot is
   rejected here; an **omitted** snapshot parses to `undefined` (graceful-degrade path).
3. **Trust boundary:** if `snapshot` present and `snapshot.activeProjectId !== projectId` →
   **400 `snapshot_project_mismatch`**. Runs before any DB write, so a bad snapshot never
   persists a message.
4. `getProjectById` ownership check → **404** if not found (Phase 4, unchanged; RLS-scoped).
5. try-block: persist user msg → list conversation → **`replyForRequest(messages, snapshot)`**
   → persist assistant msg → **201**. Unchanged 500 on throw.

New private helper `replyForRequest(messages, snapshot)` is the single reply-dispatch seam:
`snapshot ? brainstormReplyWithContext(messages, snapshot) : brainstormReply(messages)`.
**SP4 extends here** — tool registration/execution should hook into the reply path (this
helper or the SDK call inside the `claude.ts` functions), and SP4's tool inputs must be
re-validated server-side + executed via the RLS-scoped `supabaseClient` already in scope.

### `useStudioState.ts` — selection slice (resolved without touching FrameColumns/VideoEditor)
- Added `StudioSelectionState` (`activePanel: "chat"|"frames"|"editor"|null` + 3 nullable
  1-based indices), defaulting to an all-null `EMPTY_SELECTION` (panel `null`).
- Added `setSelection(partial)` (merges) + `clearSelection()`.
- Selection resets to empty on `setActiveProject` and `adoptProject` (indices are
  project-scoped; a stale slot from the prior project must not leak into the snapshot).
- Added `parseReelLenToSeconds("60s") -> 60` (deterministic, Rule 5) — the store holds the
  label, the serializer takes seconds (SP1 handoff).

### `ChatPanel.tsx`
- Reads `clipCount`/`reelLen`/`scenes`/`selection` from `useStudioState` + `frames`/`clips`
  from `useProjectPipeline`; calls `buildStudioSnapshot(...)` at send-time and sends it in the
  POST body. No new UI surface, styling untouched (Rule 3).

## Divergences from plan (and why)
1. **Selection-lifting is a follow-up (NOT done here).** Per the task scope note, I added the
   `selection` slice + setters to the store but did **not** wire `FrameColumns`/`VideoEditor`
   clicks into `setSelection` (those files are out of my Files-touched). Until that wiring
   lands, `selection` stays at the safe empty default, so the snapshot's selection fields are
   all `null` — which the nullable selection contract + SP2's "no selection" render handle
   gracefully. **Follow-up for the orchestrator:** call `setSelection({ activePanel, selected*
   Index })` from FrameColumns/VideoEditor on selection so "the scene I'm looking at" resolves
   to a real slot. Reason: lifting panel selection into the store is out of this sub-phase's
   file scope.
2. **New test file (see Files created).** The mocked-boundary tests had to live outside the
   live-stack `chat.integration.test.ts`.
3. **Snapshot is `.optional()`, not `.nullable()`.** Omitted = graceful degrade; present-but-
   malformed = caught by the body schema → 400 (matches the phase file's "missing degrades,
   invalid → 400").

## Review findings + fixes (Step B/C)
- **Trust boundary correctness:** projectId-match check runs *before* any DB write and before
  the ownership lookup; RLS still gates every `.from(...)` call via the cookie-bound client.
  401 precedes everything. Severity: would-be-high if missing — verified present + tested.
- **Graceful degrade:** confirmed `undefined` snapshot → plain `brainstormReply`; asserted by
  test. No regression to Phase 4 (the no-snapshot path is byte-for-byte the old behavior plus
  the helper indirection).
- **Zod at the boundary:** malformed snapshot rejected by `chatPostBodySchema` → 400; tested.
- **Type safety:** no `any`. `StudioSelectionState` (store) is structurally identical to
  `StudioSelection` (snapshot input) — `buildStudioSnapshot` accepts it without a cast; tsc 0.
- **Initial test failure (fixed):** test fixture UUIDs were invalid under Zod v4's strict
  `.uuid()` (version/variant nibble enforcement). Fixed the fixtures to valid v4 UUIDs. This
  is a test-only fix, not a product-code change. No critical/high issues remained.

## Validation (exact commands + results)
- `npx tsc --noEmit` → **PASS** (exit 0).
- `npx biome lint app/api/chat/route.ts app/api/chat/chat-snapshot.unit.test.ts
  components/studio/ChatPanel.tsx lib/studio/useStudioState.ts` → **PASS** (4 files, no fixes).
- `npx vitest run app/api/chat` → **PASS** (5 new tests passed; 2 live-DB integration tests
  **skipped** — `SUPABASE_TEST_*` env absent, skipped loudly by `describe.skipIf`, Rule 12).
- `npx vitest run lib/ai lib/studio` → **PASS** (32/32; SP1/SP2 + ai tests still green, no
  regression). All SDK/DB boundaries mocked — no real API/DB call in any test I added/ran.

**Skipped honestly (Rule 12):** the live-stack persistence proof (exactly-two-rows, GET reload)
in `chat.integration.test.ts` requires `SUPABASE_TEST_URL/SERVICE_ROLE_KEY/USER_ID`, which are
not present in this environment. That contract is Phase 4's and is unchanged by SP3; my mocked
suite covers the new dispatch behavior end-to-end without it.

## Definition of done: PASS
- ✅ Snapshot marking frame 3 `failed` → reaches `brainstormReplyWithContext`; the asserted
  received snapshot has slot 3 `frameStatus: "failed"`, AND `renderStudioContext(received)`
  mentions `Slot 3` + `failed` (the context the model reads names the failure). Tested.
- ✅ Snapshot `projectId` ≠ request `projectId` → **400** (`snapshot_project_mismatch`). Tested.
- ✅ No snapshot → **201** with the plain `brainstormReply` (graceful degrade). Tested.
- ✅ Unauthenticated → **401** (Phase 4 boundary preserved, even with a valid snapshot). Tested.
- Tests encode WHY (Rule 9): advisory-not-authoritative snapshot (mismatch rejected, never
  trusted to redirect the reply), graceful degrade (optional screen channel), auth boundary
  holds independent of snapshot contents.

## Concerns for the orchestrator
1. **SP4 extends `route.ts` at the `replyForRequest` seam** (see route structure above). Tool
   results must re-validate inputs server-side against the CHECK bounds and execute via the
   already-in-scope RLS-bound `supabaseClient`. The trust boundary (projectId match, 401, RLS)
   is established before that seam — SP4 should not weaken it.
2. **Selection-lifting follow-up (out of SP3 file scope):** FrameColumns/VideoEditor still hold
   local selection; wire their clicks to `useStudioState().setSelection(...)` so the snapshot's
   selection is non-null. Until then "the scene I'm looking at" resolves to no selected slot
   (graceful, per design). One file each, outside SP3's 3-file scope.
3. **Snapshot `activeProjectId` is shape-validated as `string.min(1)`, not uuid** (intentional —
   it can be a Phase-3 mock rail id). The integrity guard is the `=== projectId` match, not a
   uuid check. ChatPanel only POSTs for real (uuid) projects, so they always match in practice.

## Return summary
1. **STATUS:** SUCCESS
2. **Files touched:** `app/api/chat/route.ts`, `components/studio/ChatPanel.tsx`,
   `lib/studio/useStudioState.ts`; **created** `app/api/chat/chat-snapshot.unit.test.ts`.
3. **Validation:** PASS — tsc 0, biome 0 (4 files), vitest 5/5 new (2 live-DB skipped loudly),
   lib/ai+lib/studio 32/32 (no regression).
4. **Definition of done:** PASS (all 4 DoD checks tested; live-DB persistence is Phase 4's,
   unchanged, skipped honestly).
5. **Concerns:** SP4 extends at `replyForRequest`; selection-lifting into the store from
   FrameColumns/VideoEditor is a follow-up; snapshot stays advisory (projectId match + RLS).
```
