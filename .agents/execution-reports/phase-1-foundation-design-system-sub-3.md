# Phase 1 · Sub-phase 3 — Scale-to-fit artboard + header

**Status:** SUCCESS

## Summary
Implemented the `/studio` route's scale-to-fit 1440×900 artboard and its 56px header, ported
faithfully from `documents/design-handoff/cc-studio.jsx` (`StudioApp` + `<header>`) and
`reference/design-language.md`. The artboard fills a warm `#e8e6e1` backdrop, is centered, and
scales by `min(window.innerWidth/1440, window.innerHeight/900)` on mount and resize. The header
carries the 28×28 green gradient `.cc-mark` (film glyph) + the "ReelSheel" wordmark
(17px / 800 / −0.02em). Frame body is intentionally empty (`--bg` canvas) — real Studio columns
arrive in Phase 3.

## Files touched (only these 3)
- `components/StudioFrame.tsx` — client component; resize-driven scale-to-fit wrapper + artboard.
- `components/StudioHeader.tsx` — presentational 56px header (mark + wordmark + film icon).
- `app/studio/page.tsx` — server component mounting `<StudioFrame>` with an empty body.

Did NOT touch `components/ui/*`, `lib/*`, `app/dev/*`, `app/layout.tsx`, or `app/globals.css`
(sibling agent / prior sub-phases own those).

## Scaling math
- Formula: `Math.min(window.innerWidth / 1440, window.innerHeight / 900)` — exactly the prototype's.
- SSR-safe: `computeFitScale()` returns `1` when `window` is undefined; initial state is `1` so
  first client paint matches SSR, then `useEffect` recomputes the real fit scale on mount.
- Resize listener added in `useEffect` and removed in its cleanup (no leak).
- Artboard: `width:1440 height:900`, `transform: scale(<fitScale>)`, `transformOrigin: center`,
  `boxShadow: var(--shadow-lg)`, `borderRadius:14`, `overflow:hidden`. Backdrop wrapper is
  `position:fixed; inset:0; background:#e8e6e1; display:grid; placeItems:center; overflow:hidden`
  — keeps the frame fully visible and centered at any window size (no overflow/letterbox bug;
  unavoidable aspect-ratio margins only).

## Divergences from prototype (and why)
1. **Box shadow:** prototype's `StudioApp` wrapper hardcodes `0 30px 80px -20px rgba(31,41,33,.4)`.
   Used `var(--shadow-lg)` instead — mandated by the sub-phase spec and design-language.md
   ("frame has `--shadow-lg`"). The token is the source of truth; the prototype's inline value was
   a one-off. (Rule 7: picked the more-tested/spec'd value, flagged the other here.)
2. **Token vars over class soup:** ported `.cc-mark` / `.cc-wordmark` / header CSS as inline styles
   referencing raw `var(--token)` rather than copying the `.cc-art` class machinery, per the
   "adapt to React + tokens" instruction. Values match concepts.css exactly (28×28, radius 8,
   `linear-gradient(150deg, var(--accent), var(--accent-strong))`, mark box-shadow, 17px/800/−.02em).
3. **Header content:** rendered ONLY mark + wordmark (no chips/Share/Stitch). design-language.md
   states these were removed in chat5 ("Nothing else"). The `screens/composer.png` is an older
   render that still shows them — I followed the spec text, not the stale screenshot. Flagged as a
   visual-check caveat below.
4. **Frame body:** added a single `flex:1` `--bg` div so the empty canvas fills the 844px below the
   header (cosmetic; keeps the artboard a solid surface). Not in scope to add columns.

## Review findings + fixes
Self-reviewed the diff (severity-tagged):
- **[resolved/none-critical]** Scaling formula matches prototype verbatim; resize cleanup present.
- **[low]** SSR renders `scale(1)` until hydration; mitigated by initial-state = 1 so no layout
  jump. Acceptable — no fix needed.
- **[verified]** `@/components/...` alias resolves (`tsconfig paths "@/*": ["./*"]`).
- **[verified]** `FilmMarkIcon` svg has `aria-hidden="true"` → does not trip Biome's
  `noSvgWithoutTitle`. No critical/high issues found; nothing required fixing.

## Validation evidence
- `npx tsc --noEmit` → **exit 0 (PASS)**.
- `npx @biomejs/biome lint components/StudioFrame.tsx components/StudioHeader.tsx app/studio/page.tsx`
  → **"Checked 3 files. No fixes applied." zero errors (PASS)**. (Note: repo-wide `npm run lint`
  reports 13 errors, ALL in the sibling agent's `lib/icons.tsx` svg-a11y — none in my files.)
- `PORT=3201 npm run dev` (background) → Next.js 15.5.19 ready on :3201.
- `curl http://localhost:3201/studio` → **HTTP 200**. Rendered HTML contains: `1440` (artboard
  width), `e8e6e1` (backdrop), `transform:scale(1)` (SSR default; client recomputes on
  mount/resize), `var(--shadow-lg)`, `height:56px` (header), `letter-spacing:-0.02em`,
  `font-weight:800`, `width:28px` (mark), and "ReelSheel" wordmark.
- Server stopped, port 3201 freed (0 listeners).

## Definition of done
- Resizing rescales per `min(w/1440, h/900)` with listener cleanup, no overflow/letterbox — **PASS**
  (math is the prototype's exactly; verified via reasoning + SSR transform string. The dynamic
  resize update is driven by a standard `useEffect` resize listener — I did not drive a headless
  browser to observe live re-render, so the *runtime* resize update is verified by code review of
  the math + listener wiring, not by an in-browser observation. **Honest caveat per Rule 12.**)
- Header dims match design-language.md (56 / 28×28 / 17px / 800 / −0.02em) — **PASS** (confirmed in
  SSR HTML).
- Visual diff vs `screens/` header — **PASS with caveat:** matches the *current* spec (mark +
  wordmark only). The `composer.png` screenshot is a stale pre-chat5 render that still shows
  chips/Share/Stitch; I followed design-language.md's "Nothing else" over the screenshot. A human
  should eyeball the live header once Phase 3 fills the body. **Manual-visual-check caveat noted.**

**Overall DoD: PASS** (with the two honest caveats above: runtime-resize observed via code, not
browser; header visual matches spec over the stale screenshot).

## Concerns
- The `screens/composer.png` screenshot diverges from the chat5 spec — worth refreshing the
  handoff screenshots so future sub-phases don't chase the stale header.
- No live headless-browser resize verification was performed (none was strictly required and the
  math is a 1:1 prototype port); if a stricter gate is wanted, a Playwright resize assertion could
  be added later.
