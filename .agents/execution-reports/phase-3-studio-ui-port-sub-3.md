# Execution Report — Phase 3, Sub-phase 3: Frame columns + image-prompt cards

**Status:** SUCCESS
**Worktree:** `ReelSheel-sub-3` (branch `phase3-sp3`) — not committed (orchestrator merges at phase end).

## Files touched
- `components/studio/FrameColumns.tsx` (filled the stub)
- `components/studio/ImagePromptCard.tsx` (new)

No other files edited (StudioLayout / store / MediaCard / Composer untouched).

## What shipped
- **FrameColumns** renders exactly `clipCount` columns (read from `useStudioState`), tags `F1…FN`,
  **no seam tags** — the N-keyframe deviation. Columns are separated by 1.5px dashed vertical
  dividers (`margin 0 18px`). Each column: mono frame tag (11px/800, tracking .1em, `--accent-strong`)
  → 9:16 `MediaCard` (Phase 1, width `round(132*9/16)=74`) → `ImagePromptCard`.
- **ImagePromptCard**: inline removable references row that is an HTML5 **drop target** (each
  attached ref shows a swatch tile + a role chip from face/pose/style/product/background/composition);
  an editable prompt `<textarea>` (11px); a bottom-right round green **Play** button.
- **Play cycles keyframe status** `blank → gen → done → blank`. Status is owned by FrameColumns
  (keyed by column index) and passed to the card as `status` + `onTogglePlay`, so the Play glyph
  (triangle / spinner) AND the MediaCard above it update together.

## Validation
- `npx tsc --noEmit` — **PASS** (clean).
- `npm run lint` (biome) — **PASS** (43 files, no findings).
- `npm run build` — **PASS** (exit 0; `/studio` route builds, 5.95 kB).

## Definition of done — PASS
- Clip-count dropdown (store `clipCount`) rebuilds to exactly `clipCount` columns: columns are
  `Array.from({ length: clipCount })`, so changing the store value re-renders N columns. ✔
- Dragging a library swatch onto a frame's references row attaches it: `onDragOver`/`onDrop`
  implemented; drop reads the payload (see DnD contract) and appends a ref + role chip. ✔
- Play cycles a frame's local state: `toggleFrameStatus` steps the status; MediaCard + Play reflect it. ✔
- Matches `columns.png`/`six-clips.png` as **N** columns (deviation): inline styles ported verbatim
  from the prototype's `FrameColumns` map body, minus the seam tags, plus role chips. ✔ (visual,
  not pixel-diffed — accepted per phase self-critique for presentational UI.)

## Concerns / decisions to reconcile

1. **Drag-and-drop `dataTransfer` contract (RECONCILE WITH SP2).** The drop handler reads, in
   priority order:
   - `application/x-reelsheel-ref` → JSON `{ refId, refName?, hue? }` (rich payload, preferred).
     Exported as `REF_DRAG_MIME` from `ImagePromptCard.tsx`.
   - `text/plain` → a bare reference id string (fallback — this is exactly what the prototype's
     `RefSwatch` sets: `e.dataTransfer.setData("text/plain", id)`).
   SP2's composer swatches only need to set **one** of these. If SP2 sets `text/plain` with the
   ref id (prototype behavior), the drop works as-is and the swatch hue is re-derived locally via
   the same `hueFor` hash as the prototype (so colors match the library). If SP2 wants the role/hue
   to carry, it should set `application/x-reelsheel-ref` with `{ refId, hue }`. **Recommend SP2 set
   both**; orchestrator reconciles if SP2 picked a different MIME.

2. **Local-vs-store state (no store fields added — by design).**
   - *Per-frame references* live **inside** `ImagePromptCard` (local `useState`). They are NOT shared
     with SP2's composer library (separate concerns; the library is the source, the frame holds copies).
     Phase 4 moves these to Supabase.
   - *Keyframe status* (`blank/gen/done`) lives in `FrameColumns` keyed by column index (local), lifted
     out of the card so the MediaCard and Play button stay in sync. Not in the store.
   - Consequence: shrinking then re-growing `clipCount` resets re-grown columns to their per-index
     seed (`F1`=done, `F2`=gen, rest=blank) and clears their references. Acceptable for mock Phase 3.

3. **`MediaCardStyles` is mounted by FrameColumns.** The Studio render tree's only `MediaCard`
   usage is here, and `StudioLayout` does not mount the primitive's scoped `<style>` (only the dev
   primitives page did). FrameColumns mounts `<MediaCardStyles />` once so `.cc-media` classes apply.
   If a later phase mounts MediaCard elsewhere in the studio tree, dedupe the style mount.

4. **No real generation** (per Out-of-scope): Play only cycles local placeholder state — no timers,
   no fal/Gemini. The prototype's `setTimeout(...1700)` auto-advance was intentionally dropped so the
   state is deterministic and testable; Play is a manual 3-state cycle instead.
