# Phase 3 · Sub-phase 2 — Composer (execution report)

## Status: SUCCESS

## Implemented
Filled `components/studio/Composer.tsx` (default export, zero props) — the bottom-of-chat composer, ported faithfully from `documents/design-handoff/cc-studio.jsx` (the composer block, lines ~448–470 + `RefSwatch` lines ~286–300) and `reference/design-language.md` ("Composer").

Shipped:
- **Persistent reference library**: horizontally-scrolling row of 40×40 draggable swatches. Each swatch has a hue-hashed gradient (`hueForReferenceId`, verbatim port of the prototype's `hueFor`), drag-handle dots bottom-right, `draggable` with `dataTransfer` carrying the reference id (`effectAllowed = "copy"`), and a ✕ remove badge shown on hover. Followed by a dashed ＋ add tile.
- **1px divider** (`height: 1; background: var(--border)`).
- **Textarea** "Describe the scene you imagine…" (2 rows, uncontrolled — Phase 4 wires it).
- **Control row**: upward-opening reel-length `MiniDropdown` (10/15/20/30/45/60s) and clip-count `MiniDropdown` (2–6, rendered as "N clips"), both reading from and writing to `useStudioState` (`reelLen`/`setReelLen`, `clipCount`/`setClipCount`). A round green Generate button pushed right (CSS-triangle play glyph, ported verbatim).

## Files touched
- `components/studio/Composer.tsx` (only file; default-export / zero-props preserved)

## Divergences (Rule 7 / Rule 11 surfaced)
1. **Swatch size 40px, not 44px.** The mission brief said "44px draggable swatches", but BOTH the prototype JSX (`size={40}`, `borderRadius: 9`) and `reference/design-language.md` ("40×40 draggable swatches (radius 9)") specify 40×40. Per Rule 7 (pick the more-tested source; the design-language + prototype agree and composer.png matches), I shipped **40×40 / radius 9**. The 44px in the brief is the `RefSwatch` *default* arg, not the library size.
2. **Icons not in `lib/icons.tsx`.** The prototype uses `EIcon.clock`, `EIcon.clips`, `EIcon.plus` for the two pills and the add tile. None exist in the shared `lib/icons.tsx` set (which has `film`, `layers`, `image`, etc.), and I cannot edit that file. I inlined three tiny local glyph components (`ClockGlyph`, `ClipsGlyph`, `PlusGlyph`) copying the prototype's exact SVG paths/strokes, so the composer is pixel-faithful without touching the shared icon set.
3. **MiniDropdown `suffix` → `renderOption`.** The prototype's MiniDropdown took a `suffix="clips"` prop; the Phase 1 primitive instead exposes `renderOption`. Used `renderOption={(v) => \`${v} clips\`}` (Rule 11 — conform to the actual primitive).
4. **Mounted `MiniDropdownStyles` inside Composer.** `StudioLayout.tsx` mounts only `ChatPanelStyles` (not `MiniDropdownStyles`/`ButtonStyles`). Since I'm forbidden to edit `StudioLayout.tsx`, and without the `.cc-mini` CSS the dropdowns would render unstyled and NOT open upward, I mounted `<MiniDropdownStyles />` from within Composer (the only file I own). It's an idempotent `<style>` tag; this makes the composer self-contained, matching how the primitives ship their own `*Styles` companions. **Flag for orchestrator:** if another sub-phase also mounts `MiniDropdownStyles` on the studio page, the duplicate `<style>` is harmless but could be deduped into `StudioLayout`.

## Type bridge
- `setReelLen(nextValue as ReelLength)` — values are exactly the store's `ReelLength` strings ("10s"…"60s"); no value reshaping.
- `setClipCount(Number(nextValue) as ClipCount)` — bridges the string-typed dropdown back to the narrowed union.
- `value={String(clipCount)}` feeds the store's number into the string-typed `value`.
- Both casts carry `// Reason:` comments. No `any`.

## Self-review (Step B/C) — findings + fixes
- **CRITICAL (fixed): block-comment break.** JSDoc contained a literal `/* composer */`; the inner `*/` terminated the comment and broke parsing (~30 tsc errors). Reworded to plain text. Re-ran tsc → clean.
- **HIGH (fixed): dropdowns wouldn't render/open-upward on studio page** — `MiniDropdownStyles` was unmounted there. Fixed by mounting it inside Composer (see divergence 4).
- **LOW (kept):** textarea + Generate button are inert (no onChange/onClick) — matches the prototype and the Phase-3 mock-only scope; Phase 4 wires them.
- **Accessibility (added):** `aria-label` on the icon-only add / Generate / remove buttons.

## Validation
- `npx tsc --noEmit` → PASS (exit 0)
- `npm run lint` (biome) → PASS, 42 files, no fixes
- `npm run build` → PASS (exit 0); `/studio` route compiles (5.42 kB)

## Definition of Done: PASS
- Reel-length & clip-count dropdowns open upward (via mounted `MiniDropdownStyles`, `bottom: calc(100% + 6px)`) and write `reelLen`/`clipCount` to `useStudioState`. ✔
- Swatches add (＋ tile) / remove (✕ on hover) and are `draggable` with id payload. ✔
- Layout matches `composer.png`: scrolling swatch row + ＋ tile → divider → textarea → [reel-len][clips]…[Generate]. ✔

## Concerns
- **References kept as local state** (`useState<ReferenceItem[]>`) — confirmed, no store field exists for references (composer-only in Phase 3). Documented in the component JSDoc.
- **Store fields I wished existed:** a `references` array + `addReference`/`removeReference` actions on `useStudioState`, so the library could be shared with the frame columns' drag-drop target (SP3) in Phase 4. Today the drag payload (reference id) is emitted but no consumer in the store can resolve it cross-component. Flagged for Phase 4.
- **MiniDropdownStyles mount location** — see divergence 4; orchestrator may prefer to lift it into `StudioLayout`.
