# Phase 1 — Sub-phase 4: Shared UI primitives + logger

**Status:** SUCCESS
**Date:** 2026-06-13

## Summary
Ported the prototype's shared UI primitives (Button, Chip, MediaCard, MiniDropdown), the full
`Icon` set, and a structured-JSON logger — all hand-rolled, no shadcn — plus a `/dev/primitives`
showcase route rendering every primitive in all states for visual verification. `tsc`, Biome lint,
and Biome format all pass; the showcase serves HTTP 200; the logger emits valid JSON.

## Files touched (7, exactly as scoped)
- `lib/icons.tsx` — `Icon` set ported 1:1 from `cc-shared.jsx` (same names/paths/strokes). Each glyph
  defaults `aria-hidden="true"` (decorative) before `{...props}` so callers can override.
- `lib/logger.ts` — `logger.debug/info/warn/error`. JSON line with reserved `level`, `event`,
  `timestamp_utc` then contextual fields. `error()` requires `fix_suggestion` via `ErrorLogFields` type.
  Routes warn/error to stderr, info/debug to stdout.
- `components/ui/Button.tsx` — `.cc-btn` variants `default` / `primary` / `ghost`, size `default` / `sm`.
  Explicit `ButtonProps` extending native button attributes. CSS shipped via `<ButtonStyles />`.
- `components/ui/Chip.tsx` — status chip `ready` / `rendering` / `queued` (maps to prototype
  `done` / `run` / `queue`). Dot + "Ready", spinner + "Generating", "Queued". `<ChipStyles />`.
- `components/ui/MediaCard.tsx` — 9:16 card, states `done` (striped) / `gen` (accent-soft + 26px
  `cc-spin` .7s spinner) / `blank` (bg-2, dimmed). Optional `frameTag`, `label`, `showPlay`. `<MediaCardStyles />`.
- `components/ui/MiniDropdown.tsx` — `"use client"` pill (icon + value + chevron); popover opens
  **upward** (`bottom: calc(100% + 6px)`); selected option highlighted `--accent-soft`; outside-click closes.
- `app/dev/primitives/page.tsx` — showcase: Button (variants + sm), Chip (3 states + override),
  MediaCard (done / done+play / gen / blank), MiniDropdown (reel length + clip count), full Icon grid.

## Divergences (and why)
1. **Component CSS shipped as scoped `<style>` exporters, not global classes.** `app/globals.css`
   ships only tokens + utilities + keyframes (sub-phases 2/3 own it; I must not touch it). The prototype's
   `.cc-btn` / `.cc-chip` / `.cc-media` rules live nowhere global, so each primitive exports a
   `*Styles` component carrying its CSS verbatim from `concepts.css`. Faithful values, self-contained,
   no global-file edit. Pages mount each `*Styles` once.
2. **MediaCard `gen` uses a 26px spinner, not the prototype's scan line (Rule 7).** `concepts.css`
   `.cc-media.gen` shows a `cc-scan` sweep; `design-language.md` + the mission spec say
   "accent + spinner `gen`, use cc-spin .7s". I picked the more recent/tested spec (design-language)
   and flagged the scan variant as intentionally dropped in the JSDoc.
3. **MediaCard `blank` = `--bg-2`, dimmed.** Prototype base `.cc-media` is the striped (`done`) look and
   `.queue` only lowers opacity. `design-language.md` says `blank/queued → --bg-2, empty`, so `blank`
   sets `--bg-2` (kept the .62 dim from the prototype's queue treatment).
4. **MiniDropdown a11y roles removed.** Dropped `role="listbox"/"option"` + `aria-selected` (Biome
   `useFocusableInteractive` / `useSemanticElements` errors; phase explicitly defers a11y). Kept native
   `<button>` options + `aria-haspopup`/`aria-expanded` on the trigger and `aria-current` on the selected option.
5. **Icons `aria-hidden="true"` by default.** Required by Biome `noSvgWithoutTitle`; icons are decorative,
   so labeling belongs on the parent control. Overridable since it precedes `{...props}`.

## Self-review findings + fixes
- **[high] Biome lint: 16 errors** (13 `noSvgWithoutTitle`, 3 MiniDropdown a11y). Fixed per divergences 4–5.
- **[low] Biome format: MediaCard JSX line wrapping.** Auto-formatted (`--write`).
- Props typing: all four components expose explicit `*Props` interfaces; no `any` anywhere.
- State coverage: every documented state is rendered on the showcase (verified in HTML markers below).
- Token fidelity: CSS values copied verbatim from `concepts.css`; spinner `.7s` matches the global keyframe.
- Logger JSON validity: verified by parse test (below).

## Validation evidence
- `npx tsc --noEmit` → **PASS** (exit 0).
- `npx @biomejs/biome lint components/ lib/ app/dev/` → **PASS** (9 files, no errors).
- `npx @biomejs/biome format components/ lib/ app/dev/` → **PASS** (no diffs).
- Dev server `PORT=3202 npm run dev`, `GET /dev/primitives` → **HTTP 200** (compiled, 561 modules).
  HTML markers present: `cc-btn--primary` ×4, `cc-chip--done` ×3, `cc-chip--run` ×2, `cc-media--gen` ×2,
  `cc-media--blank` ×2, `cc-mini__pill` ×4. Server stopped, port 3202 freed (0 listeners).
- **Logger sample lines (valid JSON, parsed):**
  ```json
  {"level":"info","event":"test_event","timestamp_utc":"2026-06-13T05:12:39.313Z","a":1,"projectId":"p1"}
  {"level":"error","event":"frame_generation_failed","timestamp_utc":"2026-06-13T05:12:39.576Z","projectId":"p1","fix_suggestion":"retry the frame"}
  ```

## Definition of done
**PASS (with honest visual caveat — Rule 12).**
- `/dev/primitives` renders each primitive in all documented states using the exact tokens — **verified
  programmatically** (HTTP 200 + class markers in HTML). True pixel-fidelity vs. `screens/` is a manual
  visual check I cannot fully self-certify headlessly; the structure, token vars, and CSS values are
  copied verbatim from `concepts.css`, so fidelity is high but a human eyeball pass against
  `documents/design-handoff/screens/` is the final confirmation.
- `logger.info("test_event", {...})` emits valid JSON with the event name and fields — **verified** (parsed).

## Concerns for Phase 3 (consumers)
- **CSS delivery:** Phase 3 must mount each `*Styles` exporter where the primitives render (or hoist the
  `.cc-*` rules into a shared stylesheet). If Phase 3 prefers a global CSS-module/`globals.css` home for
  these classes, consolidate then — current approach keeps Sub-phase 4 from touching globals.css.
- **MediaCard:** Phase 3 frame columns need `MH=132` tall cards (`width≈74` at 9:16). Current API takes
  `width` + derives height; pass `width={74}`. `showPlay` is `done`-only. No image-src slot yet — frames
  render placeholders; add an `imageSrc`/children slot when real images land.
- **MiniDropdown:** controlled (`value`+`onChange`). Composer needs reel-length (10/15/20/30/45/60s) and
  clip-count (2–6) instances; `renderOption` handles the "N clips" formatting. It's a client component.
- **Button:** `default`/`primary`/`ghost` + `sm` cover composer/header needs; round Generate/Play
  action-circles in the prototype are a *separate* shape (accent circle + play triangle) — not provided
  here, build in Phase 3 if needed (out of this sub-phase's primitive set).
- **Chip:** three semantic statuses cover editor segment + frame statuses; `amber` variant from the
  prototype was not ported (unused in scope) — add if Phase 3 needs it.
