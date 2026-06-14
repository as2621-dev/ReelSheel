# Phase 1: Foundation & Design System

**Milestone:** M1 — Studio shell + chat→script
**Status:** Not started
**Estimated effort:** M

## Goal
A themed, empty Studio shell runs locally (`npm run dev`) with ReelSheel's exact design tokens, both fonts,
the scale-to-fit 1440×900 artboard, the header, and a set of reusable UI primitives matching the prototype.

## Sub-phases

### Sub-phase 1: Scaffold Next.js + tooling
- **Files touched:** `package.json`, `tsconfig.json`, `next.config.ts`, `biome.json`, `postcss.config.mjs`,
  `tailwind.config.ts`, `app/layout.tsx`, `app/page.tsx`, `.gitignore` (merge, don't clobber existing edits)
- **What ships:** Next.js 15 App Router app, TypeScript `strict: true`, Tailwind installed, Biome configured
  (120 char, double quotes per CLAUDE.md), `npm run dev` serves a blank page.
- **Definition of done:** `npm run dev` returns HTTP 200 on `/`; `npx tsc --noEmit` passes; `npm run lint`
  (Biome) passes with zero errors.
- **Dependencies:** none

### Sub-phase 2: Install design tokens + fonts
- **Files touched:** `app/globals.css`, `tailwind.config.ts`, `app/layout.tsx`
- **What ships:** every ReelSheel CSS custom property from `reference/design-language.md` defined globally
  (colors, shadows, radii, `--mono`); `cc-spin`/`cc-scan`/`cc-pulse` keyframes; Plus Jakarta Sans (400–800)
  + JetBrains Mono (400–600) loaded via `next/font`; Tailwind theme extended to map the tokens.
- **Definition of done:** an element styled `background: var(--accent)` computes to `oklch(0.66 0.13 155)`;
  `getComputedStyle` shows both font families loaded; token values match `design-language.md` exactly.
- **Dependencies:** Sub-phase 1

### Sub-phase 3: Scale-to-fit artboard + header
- **Files touched:** `components/StudioFrame.tsx`, `components/StudioHeader.tsx`, `app/studio/page.tsx`
- **What ships:** `/studio` renders the centered 1440×900 frame scaled by `min(w/1440, h/900)` on resize
  (warm `#e8e6e1` backdrop, `--shadow-lg`, radius 14, overflow hidden), with the 56px header: green
  `.cc-mark` (28×28 gradient) + "ReelSheel" wordmark (17px/800, −0.02em).
- **Definition of done:** resizing the window rescales the frame per the formula (no overflow/letterbox bug);
  header dimensions match `design-language.md`; visual diff against `documents/design-handoff/screens/` header.
- **Dependencies:** Sub-phase 2

### Sub-phase 4: Shared UI primitives + logger
- **Files touched:** `components/ui/Button.tsx`, `components/ui/Chip.tsx`, `components/ui/MediaCard.tsx`,
  `components/ui/MiniDropdown.tsx`, `lib/icons.tsx`, `lib/logger.ts`, `app/dev/primitives/page.tsx`
- **What ships:** hand-rolled primitives faithful to the prototype — `.cc-btn` variants (primary/ghost/sm),
  status chip (ready/rendering/queued), 9:16 `MediaCard` with its three states (striped `done` / accent+spinner
  `gen` / blank), upward-opening `MiniDropdown`, the `Icon` set from `cc-shared.jsx`; plus a structured-JSON
  `logger` (snake_case events, contextual fields, `fix_suggestion` on errors).
- **Definition of done:** `/dev/primitives` renders each primitive in all states matching tokens (visual check
  vs prototype); `logger.info("test_event", {...})` emits valid JSON with the event name and fields.
- **Dependencies:** Sub-phase 2

## Phase-level definition of done
`npm run dev` serves `/studio` showing the correctly-scaled, themed, empty Studio shell with the header; the
`/dev/primitives` showcase renders all primitives faithfully; `tsc --noEmit` and Biome both pass.

## Out of scope
No Supabase, no auth, no chat/AI, no real Studio columns (rail/composer/frame-columns/editor come in Phase 3).
No shadcn/ui — primitives are hand-rolled to match the prototype faithfully (revisit shadcn for a11y later).

## Open questions
- Fixed artboard vs. fluid desktop? Lean: scale-to-fit fixed artboard for M1 (faithful to prototype); reconsider
  a fluid layout post-M1 (master-plan / stack-notes flag this).

## Self-critique

**Product lens:** PASS. Phase 1 ships no user-facing brief capability by itself, but it's the unavoidable
substrate for every MVP capability. It chases nothing outside the brief (no shadcn gold-plating — explicitly
cut). The brief's riskiest assumption (Seedance i2v clip coherence across cuts) is a generation-pipeline risk
that cannot be reached until M2/M3 (frames/clips don't exist yet); forcing it into Phase 1 would invert the
dependency order.
The master plan deliberately tests it via the M3 2-clip spike — surfaced here, not papered over (Rule 12).

**Engineering lens:** PASS. All files are within the chosen stack (Next/TS/Tailwind). Each DoD is
fresh-context-verifiable (HTTP 200, `tsc --noEmit`, computed-style token equality, a showcase route). SP4 does
not cement an API shape — it's presentational primitives + logging. SP3 (frame/header) and SP4 (primitives)
are distinct concerns with disjoint files. Deviation flagged: master plan named shadcn; we hand-roll for
fidelity (Rule 7) — primitives are needed regardless since the prototype is custom.

**Risk lens:** PASS. No two sub-phases share a file (SP3: StudioFrame/Header/studio-page; SP4: ui/*, lib/*,
dev route). UI DoDs are manual visual checks against `screens/` (flagged — acceptable for pure presentation).
No irreversible changes. Painting-into-a-corner check: SP4 primitives are consumed by Phase 3, not by SP3, so
order 1→2→3→4 leaves a consistent state.

**Irreversible sub-phases:** none.
