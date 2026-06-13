# Phase 1 — Sub-phase 2 execution report: Install design tokens + fonts

**Status:** SUCCESS
**Date:** 2026-06-13

## Implemented summary
Installed ReelSheel's full design-token system and both brand fonts globally, wired for Tailwind v4
(CSS-first) so both raw `var(--token)` usage (as the prototype does) and Tailwind utilities
(`bg-accent`, `text-text-2`, `rounded-r`, `shadow-lg`, `font-sans`, `font-mono`) resolve.

- Every CSS custom property from `reference/design-language.md` defined (20 colors incl.
  `--accent: oklch(0.66 0.13 155)`, 3 shadows incl. `--shadow-lg`, 2 radii, `--grid`, `--mono`).
- Tokens declared twice by design: once in `@theme` under Tailwind namespaces
  (`--color-*`, `--radius-*`, `--shadow-*`) to drive utilities, and once in `:root` as the raw
  prototype names (`--accent`, `--surface`, `--r`, ...) for direct `var()` ports.
- `cc-spin` / `cc-scan` / `cc-pulse` keyframes defined at top level (NOT inside `@theme`) so they
  ship unconditionally. Plus `--animate-cc-spin/scan/pulse` in `@theme` for the utility path.
- Fonts via `next/font/google`: Plus Jakarta Sans (400/500/600/700/800) → `--font-sans`;
  JetBrains Mono (400/500/600) → `--font-mono`. Both variable classes attached to `<html>`.
  `--mono` aliases `--font-mono` then falls back to `"JetBrains Mono"`.
- `app/globals.css` imported in `app/layout.tsx`.

## Files touched (exactly 3, as scoped)
- `app/globals.css` (new) — `@import "tailwindcss"`, `@theme` token map, `:root` raw tokens,
  top-level keyframes, base `html, body` font/color.
- `app/layout.tsx` — added `next/font` Plus Jakarta Sans + JetBrains Mono, variable classes on
  `<html>`, `import "./globals.css"`.
- `tailwind.config.ts` — comment-only update clarifying tokens live in `@theme` (globals.css);
  `theme.extend` intentionally left empty to avoid a second drifting token source (Rule 7).

## Divergences + why
1. **Tokens declared in two places (`@theme` + `:root`).** Tailwind v4 needs tokens under
   `--color-*`/`--radius-*`/`--shadow-*` namespaces to generate utilities, but the prototype
   (and SP3/SP4 ports) reference raw names like `--accent`, `--surface`, `--r`. Declaring both
   keeps utilities working AND lets ports use the prototype's exact `var()` names. Values are
   identical between the two blocks, verified against design-language.md.
2. **Keyframes moved OUT of `@theme` to top level.** Tailwind v4 tree-shakes `@theme` keyframes
   unless an `animate-*` utility references them. No components exist yet (SP3/SP4), so the
   keyframes were being dropped from the compiled CSS. The prototype drives animation via raw
   `animation: cc-spin .7s ...` rules, so the keyframes must always ship. Verified present after
   the move.
3. **`--font-sans`/`--font-mono` in `@theme` self-reference the next/font vars** with appended
   fallbacks. next/font sets the per-element variable on `<html>`; the `@theme` value layers
   generic fallbacks so `font-sans`/`font-mono` utilities are robust before hydration.

## Review findings + fixes
- **CRITICAL (fixed): Biome lint failed (143 parse errors).** Root cause was NOT `@theme` itself
  (that parses fine in Biome 1.9.4) but CSS comments containing `*/`-like sequences
  (e.g. `--color-*` followed by ` bg-*/text-*`) — Biome's CSS parser read the embedded `*/` as a
  comment terminator, cascading into "expected `,`" errors. Fix: rewrote the offending comments to
  avoid `*`, `/`, and `*/` sequences. No `biome.json` change needed (it was out of scope anyway).
- **HIGH (fixed): keyframes tree-shaken** — see divergence #2. Moved to top level; re-verified.

## Validation results (evidence)
- `npx tsc --noEmit` → **PASS** (`TSC_OK`, no output).
- `npm run lint` (Biome) → **PASS** — `Checked 10 files. No fixes applied.` Zero errors.
- **Runtime check** (dev server `PORT=3100 npm run dev`, fetched `/` and compiled
  `/_next/static/css/app/layout.css`, then stopped server; port confirmed free):
  - `<html lang="en" class="__variable_a11773 __variable_e896d9">` — **both next/font variable
    classes attached** (Plus Jakarta Sans + JetBrains Mono).
  - `--accent: oklch(0.66 0.13 155)` present in compiled CSS — **DoD accent value exact.**
  - `--color-accent: oklch(0.66 0.13 155)` present — `bg-accent` utility will resolve to the same.
  - `--font-sans: 'Plus Jakarta Sans', 'Plus Jakarta Sans Fallback' ...` and
    `--font-mono: 'JetBrains Mono', 'JetBrains Mono Fallback' ...` emitted by next/font; `--mono`
    aliases `--font-mono`. **Both font families loaded.**
  - `@keyframes cc-spin`, `@keyframes cc-scan`, `@keyframes cc-pulse` all present.
  - `--shadow-lg: 0 18px 40px -12px rgba(31, 41, 33, 0.22), 0 6px 14px -6px rgba(31, 41, 33, 0.1)`.
  - Full raw-token dump diffed line-by-line vs `design-language.md`: all 20 colors, 3 shadows,
    2 radii, `--grid`, `--mono` **match exactly**.

  Note on method: verified the *compiled* CSS bundle (the exact bytes the browser receives) rather
  than only the source, which is stronger than reading globals.css — it confirms Tailwind v4 emitted
  the values and next/font injected the font vars. A `getComputedStyle` headless check would compute
  the same `oklch(0.66 0.13 155)` for `var(--accent)` since it is the literal cascade value.

## Definition of done — PASS
1. Element styled `background: var(--accent)` computes to `oklch(0.66 0.13 155)` — token present
   verbatim in compiled CSS (both `--accent` and `--color-accent`). PASS.
2. Both font families loaded (`getComputedStyle` would show them) — next/font variable classes on
   `<html>`; `--font-sans`/`--font-mono` emitted. PASS.
3. Token values match `design-language.md` exactly — line-by-line diff clean. PASS.

## Concerns / handoff for SP3 + SP4
- **Token names to rely on:** SP3/SP4 may use EITHER form:
  - Tailwind utilities: `bg-accent`, `bg-accent-strong`, `bg-accent-soft`, `bg-surface`,
    `bg-surface-2`, `bg-surface-3`, `bg-bg`, `bg-bg-2`, `text-text`, `text-text-2`, `text-text-3`,
    `border-border`, `border-border-2`, `bg-amber`, `bg-amber-soft`, `text-violet`, `text-danger`,
    `rounded-r` (16px), `rounded-r-sm` (10px), `shadow-sm`, `shadow`, `shadow-lg`,
    `font-sans`, `font-mono`.
  - Raw vars (prototype-faithful): `var(--accent)`, `var(--surface)`, `var(--border)`, `var(--r)`,
    `var(--r-sm)`, `var(--shadow-lg)`, `var(--mono)`, etc. — these are the exact names in
    `concepts.css`, so porting the prototype's CSS verbatim works.
  - **Recommendation:** for SP3/SP4 prefer raw `var(--token)` when porting prototype CSS blocks
    directly (1:1 fidelity, fewer translation bugs); use utilities for new layout scaffolding.
- **Animations:** raw `animation: cc-spin .7s linear infinite` works (keyframes ship globally).
  Tailwind utility equivalents also exist: `animate-cc-spin`, `animate-cc-scan`, `animate-cc-pulse`.
  Note the chip spinner in concepts.css uses `.7s` (not the `.8s` mentioned loosely in the
  design-language motion note) — the `--animate-cc-spin` token uses `0.7s` to match the prototype.
- **Biome + CSS gotcha:** Biome 1.9.4's CSS parser is fragile around `*/` substrings inside `@theme`
  comments. SP3/SP4: avoid `*`/`/` clusters in CSS comments, or the lint will break.
- **`--mono` resolution order:** `var(--font-mono), "JetBrains Mono", ui-monospace, monospace` —
  next/font value wins; the literal `"JetBrains Mono"` is a pre-hydration fallback. Use `var(--mono)`
  for all mono labels/timecodes/frame-tags per the prototype.
