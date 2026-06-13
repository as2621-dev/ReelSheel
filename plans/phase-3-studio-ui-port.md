# Phase 3: Studio UI Port (faithful, local state)

**Milestone:** M1 — Studio shell + chat→script
**Status:** Not started
**Estimated effort:** L

## Goal
The full three-column Studio renders pixel-faithfully from local/mock state — collapsible projects rail, chat
panel + composer (reference library + dropdowns), reel editor (timeline + trim + preview), and the N+1 frame
columns — driven by a shared studio state, with the clip-count and reel-length dropdowns reshaping the pipeline
live (matching `cc-studio.jsx`).

## Sub-phases

### Sub-phase 1: Layout shell + projects rail + chat + shared state
- **Files touched:** `components/studio/StudioLayout.tsx`, `components/studio/ProjectsRail.tsx`,
  `components/studio/ChatPanel.tsx`, `lib/studio/useStudioState.ts`, and **empty stubs**
  `components/studio/Composer.tsx`, `components/studio/FrameColumns.tsx`, `components/studio/VideoEditor.tsx`;
  wire into `app/studio/page.tsx`
- **What ships:** the three-column flex body (rail 224↔56 collapsible, chat panel 348, pipeline main) with the
  projects rail (active highlight, "New project") and chat conversation bubbles (`.cc-msg` me/ai); a shared
  `useStudioState` store (Zustand) holding `clipCount` (default 4), `reelLen` (default "30s"), `projects`,
  `activeProject`, mock `messages`; the three sibling stubs render placeholders so `StudioLayout` is **owned
  solely by this sub-phase** (later sub-phases fill the stubs without editing `StudioLayout`).
- **Definition of done:** `/studio` renders all three columns; rail collapses/expands (224↔56); bubbles match
  prototype styling; `useStudioState` is the single source for `clipCount`/`reelLen`; visual diff vs
  `documents/design-handoff/screens/`.
- **Dependencies:** none (consumes Phase 1 primitives + tokens)

### Sub-phase 2: Composer (reference library + dropdowns + generate)
- **Files touched:** `components/studio/Composer.tsx` (fills the stub)
- **What ships:** the bottom composer — a persistent horizontally-scrolling **reference library** of draggable
  44px swatches (hue-hashed, ✕ removable) + a dashed ＋ add tile; a 1px divider; the "Describe the scene you
  imagine…" textarea; an upward-opening **reel-length** dropdown (10/15/20/30/45/60s) and **clip-count**
  dropdown (2/3/4/5/6 "clips") both writing `useStudioState`; a round green Generate button.
- **Definition of done:** dropdowns open upward and update `clipCount`/`reelLen` in the store; swatches
  add/remove and are `draggable`; layout matches `screens/composer.png`.
- **Dependencies:** Sub-phase 1

### Sub-phase 3: Frame columns + image-prompt cards
- **Files touched:** `components/studio/FrameColumns.tsx` (fills the stub),
  `components/studio/ImagePromptCard.tsx`
- **What ships:** `N+1` frame columns (from `clipCount`) separated by dashed dividers, each = mono frame tag
  (`F0`…), a 9:16 `MediaCard` (Phase 1) centered on top, and an image-prompt card (inline removable references
  row that is a drop target, editable prompt textarea, bottom-right round Play button that toggles that frame
  `blank→gen→done` locally).
- **Definition of done:** changing the clip-count dropdown rebuilds the columns to `clipCount+1`; dragging a
  library swatch onto a frame's references row attaches it; Play cycles a frame's local state; matches
  `screens/columns.png` and `screens/six-clips.png`.
- **Dependencies:** Sub-phase 1 (state + MediaCard); reads `clipCount` set by Sub-phase 2 (works on the default
  if 2 isn't done yet)

### Sub-phase 4: Reel editor (timeline + preview + trim)
- **Files touched:** `components/studio/VideoEditor.tsx` (fills the stub)
- **What ships:** the simplistic editor card — a ruler of mono timecodes; a track with the `clipCount` clips
  laid end-to-end (sprocket fill, `C1` label, `F0→F1` tag, status chip, duration); **two green trim handles**
  per clip (drag in/out, ripple so clips stay contiguous, hatched "trimmed" tail); a draggable scrub playhead;
  a 9:16 preview monitor with centered play/pause; the export icon beside the `0:05 / 0:30` timecode.
- **Definition of done:** dragging a trim handle reduces the total footage and ripples following clips;
  scrubbing moves the playhead; changing clip-count/length rebuilds clips and durations
  (`reelSec / clipCount`); matches the editor in `screens/gen.png`.
- **Dependencies:** Sub-phase 1 (state); reads `clipCount`/`reelLen` from the store

## Phase-level definition of done
`/studio` renders the complete Studio faithfully from local state; changing the reel-length and clip-count
dropdowns live-reshapes both the frame columns (`N+1`) and the editor clips (`N`, durations recomputed);
references drag from the library onto frames; trim handles work. Verified visually against all `screens/`.

## Out of scope
No real persistence or AI (Phase 4 swaps mock state for Supabase + Realtime). No Trigger/fal. The Play buttons
toggle **local** placeholder state only.

## Open questions
- Zustand vs React context for `useStudioState`? Lean Zustand (CLAUDE.md allows it when cross-component state
  is non-trivial — here clipCount/reelLen feed composer, columns, and editor).

## Self-critique

**Product lens:** PASS. This delivers the brief's "see the whole reel plan on one no-scroll screen" — the core
UX insight. The live clip-count→`N+1` frames reshaping makes the **seam model visible**, which is the product's
differentiator, so the design-model risk is exercised here interactively (not the generation risk — that's M3).
Nothing outside the brief (Play is local-only; no premature generation). 90-day metric: this is a necessary
visible step toward it, not itself measurable yet.

**Engineering lens:** PASS after a boundary fix. **Finding (P1, fixed):** originally SP2/3/4 each needed to edit
`StudioLayout` to mount their component → file-conflict. Resolved by having SP1 create `StudioLayout` plus empty
stub files for `Composer`/`FrameColumns`/`VideoEditor` and a shared `useStudioState`; SP2–4 only fill their own
stub. So no later sub-phase edits `StudioLayout`. Each DoD is checkable in a fresh context (dropdown changes
store value → column count; trim drag reduces footage total). SP4 (editor) doesn't lock anything SP1–3 need
flexible — it only consumes store state. SP2 (composer) and SP3 (columns) are distinct (input controls vs
pipeline display), not the same thing.

**Risk lens:** PASS. File boundaries are disjoint by construction (each sub-phase owns its own component file;
`StudioLayout` + store owned only by SP1). DoDs are manual visual checks against `screens/` (flagged — accepted
for presentational UI) plus concrete behavioral checks (count rebuild, footage decrease). No irreversible
changes. Painting-into-a-corner: SP1 establishes the store/stubs first, so executing 1→2→3→4 always leaves a
renderable tree (stubs render placeholders until filled).

**Irreversible sub-phases:** none.
