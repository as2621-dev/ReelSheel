# Execution Report — Phase 3, Sub-phase 4: Reel editor (timeline + preview + trim)

**Status:** SUCCESS
**Files touched:** `components/studio/VideoEditor.tsx` (only)

## What shipped
Filled the `VideoEditor` stub (default export, zero props) with the simple reel-editor card,
ported faithfully from `documents/design-handoff/cc-studio.jsx`'s `VideoEditor`, reconciled with
the 4-keyframe model (Rule 7): clip tags show the **scene** (`S1`…`SN`), not the old seam frame
tag (`F0 → F1`).

Anatomy (matches `reference/design-language.md` "Reel editor" + `screens/gen.png`):
- Ruler of mono timecodes (one per clip start + the edited total, right-aligned).
- Track of `clipCount` clips laid end-to-end: sprocket fill, `C1`…`CN` label, scene tag
  `S1`…`SN`, status chip, duration `Xs`.
- Two green trim handles per clip (`ew-resize`, 13px) with ripple-stitch + hatched "trimmed" tail.
- Draggable scrub playhead.
- 9:16 preview monitor (`#1f2921`) with centered play/pause and the export (`layers`) icon beside
  `0:15 / 1:00`.

## Validation
- `npx tsc --noEmit` — **PASS** (clean).
- `npm run lint` (Biome) — **PASS** (0 errors, 0 warnings).
- `npm run build` (Next.js prod) — **PASS** (`/studio` builds, 6.38 kB).

## Definition of done — PASS (all 4 behaviors)
1. **Trim reduces total footage + ripples following clips:** `startTrimDrag` mutates only the
   dragged clip's local `trims[i]`; the `segments` `useMemo` re-accumulates `startSeconds` from
   trimmed lengths so following clips stay contiguous; `editedTotalSeconds` = Σ trimmed lengths
   shrinks. ✓
2. **Scrubbing moves the playhead:** track `onPointerDown={startScrub}` → `setPlayheadSeconds`;
   playhead `left = playheadSeconds * pixelsPerSecond`. ✓
3. **Clip-count / reel-length rebuild + recompute durations:** `buildClips(clipCount, reelSeconds)`
   memoized on `[clipCount, reelSeconds]`; an effect resets trims/transport when it changes;
   per-clip duration = `reelSec / clipCount` (from pipeline-math). ✓
4. **Clip tags show scenes (`S1`…`SN`), not seam frames:** `sceneTag = `S${clipIndex}``. ✓

## Concerns / decisions
- **pipeline-math reuse (Rule 2/8):** reused `buildClips(clipCount, reelLengthSeconds)` from
  `lib/pipeline-math.ts` for the per-clip duration (`reelSec / clipCount`) instead of
  reimplementing the slot arithmetic. It fit cleanly: store `clipCount` is `2..6` (matches its
  `assertValidClipCount` range) and `durationSeconds` is exactly what the editor needs. Its other
  fields (`batchKey`, `sourceFrameIndex`, etc.) are ignored here — acceptable, it's the canonical
  builder. `assertPipelineInvariants` / `buildFrames` were not needed (no frame rendering in SP4).
- **Local trim state (per the mission):** per-clip trim window (`trims: ClipTrim[]`), selection,
  playhead, and play/pause are **local component state** — there is NO store field for trim in
  Phase 3. Phase 4 wires real persistence (clips table already has `trim_in/out_seconds`).
- **Demo clip status is local mock:** `buildClips` seeds every clip `status: "blank"`. To match
  the visual target (`gen.png` shows ready/rendering/queued), the editor derives a demo status
  locally (`seedClipStatus`: clip 1 ready, clip 2 rendering, rest queued), mirroring the
  prototype's per-index seed. This is presentation-only mock state, replaced by real pipeline
  status in Phase 4.
- **`Chip` primitive reuse (Rule 1):** clip status chip uses the Phase 1 `Chip` component
  (mapping done→ready, gen→rendering, queued→queued) and mounts `<ChipStyles />` once inside the
  card (StudioLayout does not mount it globally; verified no double-mount).
- **`reelLen` → seconds:** parsed with `Number.parseInt(reelLen, 10)` ("60s" → 60); every store
  `ReelLength` option is `<digits>s`, so this is total.
- **`pause` icon:** the shared `Icon` set ships `play` but not `pause`; added a tiny local
  `PauseGlyph` SVG (matches the prototype's `EIcon.pause`).
- **Styling convention (Rule 11):** matched the prototype/SP1 convention — inline styles ported
  verbatim from `cc-studio.jsx`, tokens via `var(--…)` (no hardcoded hex except the `#1f2921`
  player bg and white overlays, which the prototype hardcodes too). The dark preview player is
  built inline (not `MediaCard`, which is a light card) — same as the prototype.
- No `any` casts. One `// Reason:`-free composite key for sprocket cells
  (`sprocket-${clipIndex}-${index}`) — composite keys don't trip Biome's `noArrayIndexKey`.

## Did NOT touch
StudioLayout, the store, pipeline-math, or any sibling component. Default-export / zero-props kept.
