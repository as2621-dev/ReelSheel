# Reference — Design Language

**Why this exists:** `/run-phase` rebuilds the Studio UI from this file, not from the prototype. Every
token, dimension, and component anatomy below is lifted verbatim from the final design
(`documents/design-handoff/concepts.css` + `cc-studio.jsx`). Keep it self-contained.

**When to update:** whenever a UI phase changes a shared token, adds a component, or revises layout
dimensions. This is the single source of truth for ReelSheel's look — it IS our design system (the remote
`design-references` library is marketing/landing sections, not a closer match, so we keep our own).

## Brand
ReelSheel — light, airy, soft. Warm off-white surfaces, pastel-green accent, generous rounding, soft
shadows. Reads friendly and unhurried, never "pro tool" heavy. Wordmark weight 800, tracking −0.02em, with a
green film-strip mark.

## Color tokens (OKLCH — copy exactly)
```css
--bg:           #fbfbf8;            /* app background (warm off-white) */
--bg-2:         #f4f5f1;            /* chat panel background */
--grid:         rgba(31,41,33,0.05);
--surface:      #ffffff;            /* cards, panels */
--surface-2:    #f7f8f5;
--surface-3:    #eef0ea;
--border:       oklch(0.925 0.006 150);
--border-2:     oklch(0.875 0.008 150);
--text:         oklch(0.31 0.013 155);   /* primary text */
--text-2:       oklch(0.52 0.012 155);   /* secondary */
--text-3:       oklch(0.66 0.01 155);    /* tertiary / mono labels */
--accent:       oklch(0.66 0.13 155);    /* pastel green — primary actions, active, connections */
--accent-strong:oklch(0.57 0.14 155);    /* hover / strong accent text */
--accent-soft:  oklch(0.955 0.035 155);  /* accent backgrounds, "ready" chips */
--accent-line:  oklch(0.72 0.12 155);
--amber:        oklch(0.74 0.12 70);
--amber-soft:   oklch(0.96 0.04 75);
--violet:       oklch(0.62 0.11 290);
--danger:       oklch(0.62 0.16 25);
```

## Shadows, radii, motion
```css
--shadow-sm: 0 1px 2px rgba(31,41,33,0.05), 0 1px 1px rgba(31,41,33,0.04);
--shadow:    0 6px 16px -6px rgba(31,41,33,0.14), 0 2px 6px -2px rgba(31,41,33,0.08);
--shadow-lg: 0 18px 40px -12px rgba(31,41,33,0.22), 0 6px 14px -6px rgba(31,41,33,0.1);
--r: 16px;  --r-sm: 10px;
/* keyframes */
@keyframes cc-spin  { to { transform: rotate(360deg); } }    /* spinners, .8s/.7s linear infinite */
@keyframes cc-scan  { 0% { top:-34%; } 100% { top:100%; } }  /* rendering scan-line, 1.5s ease-in-out */
@keyframes cc-pulse { 0%,100% { opacity:.55 } 50% { opacity:1 } }
```

## Typography
- **Sans:** `Plus Jakarta Sans` (400/500/600/700/800) — everything.
- **Mono:** `JetBrains Mono` (400/500/600) — `--mono` — labels, timecodes, frame tags (F1…), tech chips.
- Import: `https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400..800&family=JetBrains+Mono:wght@400..600&display=swap`
- Scale (from prototype): wordmark 17px/800; panel titles 12.5px/800; body/bubble 13.5px/1.55; prompt text
  11px/1.5; mono labels 8–9.5px uppercase tracking .07em; frame tag 11px/800 tracking .1em accent-strong.

## Layout (fixed 1440×900 desktop, scale-to-fit, never mobile)

> **⚠ Architecture deviation from `cc-studio.jsx` (Rule 7).** The prototype was drawn for the old **seam
> model** (`N+1` keyframes, `F0…FN`, clip tag `F(i)→F(i+1)`). ReelSheel adopts the **4-keyframe pipeline**:
> **`N` keyframes** (one per clip, 1:1), tags `F1…FN`, **no seam labels**. Port everything else faithfully
> (tokens, dimensions, components, interactions); only the frame-column count, tag values, and clip labels
> change. The structural lines below already reflect the new `N`-keyframe model.

The whole app renders into a 1440×900 frame centered and scaled by
`min(window.innerWidth/1440, window.innerHeight/900)` (see `StudioApp` in `cc-studio.jsx`). Background behind
the frame is `#e8e6e1`; frame has `--shadow-lg`, radius 14, overflow hidden.

- **Header:** height 56, white, bottom border `--border`. Left: green `.cc-mark` (28×28, radius 8, gradient
  accent→accent-strong) + "ReelSheel" wordmark. Nothing else (chips/Share/Stitch were removed in chat5).
- **Body:** height 844 (frame minus header), `display:flex`, three columns:
  1. **Projects rail** — `width: 224 (open) ↔ 56 (collapsed)`, transition `.18s`. Header row 52px: "Projects"
     title + collapse chevron (rotates). List of project buttons: active = `--accent-soft` bg +
     `--accent-strong` text + green film icon tile; inactive = `--text-2`. Footer: dashed "New project"
     button with ＋ icon. Scrollbars hidden.
  2. **Chat panel** — `width: 348`, `--bg-2`, right border. Two regions:
     - **Conversation** (flex:1, scrolls): "Conversation" title; message bubbles. `.cc-msg.me`
       right-aligned `--accent-soft` bubble; `.cc-msg.ai` left `--surface` bubble with border, top-left
       radius 4. Plain text only — no status/progress bars (settled in chat3).
     - **Composer** (bottom, white, top border, padding 14): a horizontal scrollable **reference library**
       row of 40×40 draggable swatches (radius 9) + a dashed ＋ add tile; a 1px divider; a 2-row textarea
       "Describe the scene you imagine…"; a control row with two `MiniDropdown`s
       (**reel length** clock icon: 10s/15s/20s/30s/45s/60s; **clip count** clips icon: 2/3/4/5/6 "clips")
       and a round green **Generate** play button pushed right.
  3. **Pipeline (main)** — flex:1, padding `20px 26px`, vertical stack gap 14:
     - **Reel editor** (`VideoEditor`) card (radius 16, border, `--shadow`): body is `display:flex` of a
       **timeline** (left, flex:1) and a **preview monitor** (right, `order:2`, width 190). Timeline: a
       ruler row of mono timecodes; a track (`--surface-2`, radius 10, minHeight 150) with clip segments
       laid end-to-end. Each segment shows a sprocket fill, label (`C1`…), its scene tag (`S1`…), a status
       chip, a duration `Xs`, and **two green trim handles** (13px wide, `ew-resize`) for in/out points; trimmed tail
       shows a hatched "trimmed" zone; a draggable playhead scrubs. Preview monitor: a mono timecode row
       `0:05 / 0:30` + an export icon button (`layers` icon, accent), then a 9:16 player (`#1f2921` bg) with
       a centered round play/pause button.
     - 1px divider.
     - **Frame columns** (`FrameColumns`): a horizontal flex of **N** columns (one keyframe per clip,
       `= clipCount`) separated by 1.5px **dashed** vertical dividers (margin 0 18px). Each column, centered,
       gap 16: a mono **frame tag** (`F1`…, accent-strong); a **9:16 `MediaCard`** (the keyframe image,
       MH=132 tall, MW=round(132*9/16)≈74); and an **image-prompt card** (flex:1, white, radius 12)
       containing — top: an inline removable **references-used** row (drop target, mono "drag references
       here" hint when empty; refs carry a role: face/pose/style/product/background/composition); middle: an
       editable Nano-Banana-Pro prompt `textarea` (11px); bottom-right: a round green **Play** button
       (generate this keyframe).

## Component anatomy & states
- **9:16 media (`MediaCard` / `.cc-media`):** three states by background only (no status tag):
  - `done` → diagonal stripe fill `repeating-linear-gradient(45deg, --surface-2 0 9px, --surface-3 9px 18px)`
    (placeholder for the real image).
  - `gen` → `--accent-soft` bg + centered 26px spinner (3px ring, accent top).
  - `blank/queued` → `--bg-2`, empty (not started). (Settled in chat4: state is communicated purely visually.)
- **Status chip (`statusChip`):** `done` = green dot "ready"; `gen` = spinner "rendering"; `queued` = "queued".
- **Buttons:** `.cc-btn` (13px/600, radius 10); `.primary` = accent bg white text; `.ghost` transparent;
  `.sm` 11.5px. Round action buttons (Generate / per-frame Play) are accent circles 30–34px with a white
  play triangle (`borderLeft` triangle trick), spinner while `gen`.
- **MiniDropdown:** pill button (icon + value + chevron) opening **upward** (it sits at panel bottom); options
  popover with `--accent-soft` highlight on the selected value.
- **Reference swatch (`RefSwatch`):** colored gradient tile (hue hashed from id), draggable (drag handle dots),
  optional ✕ remove badge. The same swatch appears in the library and inline in each frame's references row.

## Interaction rules (from the transcripts — honor these)
- **Clip count & reel length drive everything:** choosing N clips builds **N** keyframes + N editor clips
  (1:1); reel length sets per-clip duration (`reelSec / clipCount`) and the ruler. Default 60s / 4 clips →
  15s per clip (matches the pipeline default).
- **References are persistent** (a library you pull from), per-project, draggable from the composer onto any
  frame's references row; removable with ✕. Style refs are conceptually "baked into all prompts."
- **Per-frame Play** generates that keyframe's image above it (blank→spinner→image); plus an auto/"generate
  all" that submits all N keyframes as one Gemini Batch job.
- **Keyframe labels:** `F(i)` is the single keyframe for scene/clip `i` (1:1). Clip tag is its scene (`S(i)`);
  there is no `F(i)→F(i+1)` seam tag.
- **Editor is intentionally simple:** trim in/out per clip, scrub, play. No split/zoom/sound (all removed
  across chats). Ripple-stitch (clips butt together, no gaps).

## Skills to lean on (remote design-references)
Lift interaction polish from the remote skills index when building (fetch on demand per
`design-references/RESOURCES.md`): a **drag-and-drop** skill (composer→frame reference assignment), a
**timeline/scrubber** interaction skill (trim handles + playhead), and a **micro-interaction/spinner** skill
(generation states). Confirm exact slugs from the remote `skills/INDEX.md` at build time.
