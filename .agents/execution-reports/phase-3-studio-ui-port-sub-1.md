# Phase 3 · Sub-phase 1 — Layout shell + projects rail + chat + shared state

**Status:** SUCCESS
**Owner:** SP1 (owns `StudioLayout` + `useStudioState` + the three stubs)

## What was implemented
The three-column Studio body inside the existing 1440×900 `StudioFrame`:
- **ProjectsRail** — collapsible rail (224 open ↔ 56 collapsed, `width .18s ease`). 52px header
  ("Projects" + rotating chevron), project buttons (active = `--accent-soft` bg + `--accent-strong`
  text + green `--accent` film tile; inactive = `--text-2` + `--bg-2` tile, truncated names), dashed
  "New project" footer (open only) wired to `addProject`. Scrollbars hidden via scoped reset.
- **ChatPanel** — 348px `--bg-2` column. "Conversation" title + message bubbles rendered from the
  store using the exact `.cc-msg`/`.cc-bubble` CSS ported verbatim from `concepts.css` (me =
  right `--accent-soft`, top-right radius 4; ai = left `--surface` + border, top-left radius 4).
  Mounts `<Composer />` at the bottom.
- **useStudioState** — Zustand v5 store (installed `zustand ^5.0.14`). Single source of truth.
- **StudioLayout** — composes rail + chat + pipeline main (VideoEditor → 1px divider →
  FrameColumns), padding `20px 26px`, gap 14. Mounts `ChatPanelStyles` + a scoped scrollbar reset.
- **Stubs** — `Composer`, `FrameColumns`, `VideoEditor` each default-export a labeled placeholder
  so the tree renders. SP2/3/4 replace the bodies only.
- Wired `<StudioLayout />` into `app/studio/page.tsx`.

## Files created / modified
Created:
- `lib/studio/useStudioState.ts`
- `components/studio/StudioLayout.tsx`
- `components/studio/ProjectsRail.tsx`
- `components/studio/ChatPanel.tsx`
- `components/studio/Composer.tsx` (stub)
- `components/studio/FrameColumns.tsx` (stub)
- `components/studio/VideoEditor.tsx` (stub)

Modified:
- `app/studio/page.tsx` (body now renders `StudioLayout`)
- `package.json` + `package-lock.json` (zustand install)

## Divergences (+ why)
- **Local collapse state, not in the store.** The rail's open/closed flag lives in `ProjectsRail`
  (`useState`), not `useStudioState` — it never reshapes the pipeline, so per CLAUDE.md Rule 2 it
  doesn't belong in shared cross-component state. Store holds only pipeline-driving + data state.
- **Scrollbar reset scoped to `.cc-studio-body`**, not the prototype's global `.cc-art`. Deliberate
  so it can't leak into `/login` or `/dev/primitives`. Same effect inside the studio body.
- **`PlusGlyph` defined locally in ProjectsRail.** The shared `Icon` set (`lib/icons.tsx`) has no
  plus glyph and that file is outside SP1's scope (Rule 3). SP2's composer also needs ＋; the
  orchestrator may want to centralize a `plus` icon in `lib/icons.tsx` later (low priority).
- **N-keyframe model honored in the stubs' copy** (labels say "F1…FN, no seam tags"); SP1 ships no
  real columns/clips, so nothing to port from the seam model here.

## Review findings + fixes
- Caught a self-bug during implementation: `StudioLayout` referenced `.cc-studio-body` in its
  scoped style but the wrapper div lacked the class — **fixed** (added `className="cc-studio-body"`).
- No `any`, verbose names throughout, strict types, JSDoc on every component/exported symbol per
  CLAUDE.md. Inline styles use raw `var(--token)` matching the Phase 1 port convention (Rule 11).
- No critical/high/medium issues outstanding.

## Validation
- `npx tsc --noEmit` → **PASS** (exit 0)
- `npm run lint` (Biome) → **PASS** (42 files, no diagnostics)
- `npm run build` → **PASS** (`/studio` route compiles, 3.66 kB)

## Definition of done — PASS
- `/studio` renders all three columns (rail + chat + pipeline) → build compiles the route.
- Rail collapses/expands 224↔56 with `.18s` transition → local `isOpen` toggles width.
- Bubbles match prototype styling → `.cc-msg`/`.cc-bubble` CSS copied verbatim from `concepts.css`.
- `useStudioState` is the single source for `clipCount` (4) / `reelLen` ("60s") → store holds both.
- Stubs render placeholders → all three default-export labeled boxes.
(Visual screenshot diff not runnable in this agent; structure/dimensions verified against
`reference/design-language.md` + `cc-studio.jsx` line-by-line.)

## Concerns for the orchestrator — STORE + STUB CONTRACTS (SP2/3/4 must consume these)

### `useStudioState` shape (import from `@/lib/studio/useStudioState`)
Exported types: `ReelLength` (`"10s"|"15s"|"20s"|"30s"|"45s"|"60s"`), `ClipCount`
(`2|3|4|5|6`), `StudioProject`, `MessageRole`, `StudioMessage`, `StudioState`.

State fields:
- `clipCount: ClipCount` (default `4`)
- `reelLen: ReelLength` (default `"60s"`)
- `projects: StudioProject[]`  — `{ project_id, project_name }`
- `activeProjectId: string`
- `messages: StudioMessage[]`  — `{ message_id, message_role, message_text }`

Actions:
- `setClipCount(next: ClipCount): void`
- `setReelLen(next: ReelLength): void`
- `setActiveProject(projectId: string): void`
- `addProject(projectName: string): void`
- `addMessage(message: Omit<StudioMessage, "message_id">): void`

**SP2 (Composer):** read `clipCount`/`reelLen`, call `setClipCount`/`setReelLen`. NOTE the
dropdown option types are **narrowed** — clip-count options must be `ClipCount` (number literals
2–6) and reel-length options must be `ReelLength` strings, or `setClipCount`/`setReelLen` won't
type-check. The Phase 1 `MiniDropdown` is **string-typed** (`value: string`, `options: readonly
string[]`, `onChange: (v: string) => void`), so SP2 will need to map/cast between the
`MiniDropdown` string contract and the store's narrowed unions (e.g. parse `"4"` → `4 as ClipCount`).

**SP3 (FrameColumns):** read `clipCount`; build exactly `clipCount` columns, tags `F1…F{clipCount}`.

**SP4 (VideoEditor):** read `clipCount` + `reelLen`; `reelSec = parseInt(reelLen)`, per-clip
`dur = reelSec / clipCount`; build `clipCount` clips C1…C{n}, scene tags S1…S{n} (no seam tags).

### Stub contracts (each is a default export, **no props**)
- `components/studio/Composer.tsx` → `export default function Composer(): JSX.Element`
- `components/studio/FrameColumns.tsx` → `export default function FrameColumns(): JSX.Element`
- `components/studio/VideoEditor.tsx` → `export default function VideoEditor(): JSX.Element`

SP2/3/4 must keep the **default export + zero-prop signature** (StudioLayout imports them as
default, propless). They pull all config from `useStudioState` directly — do NOT add props.
SP2/3/4 must NOT edit `StudioLayout.tsx`. `Composer` is mounted inside `ChatPanel` (bottom of the
348px column), so its outer element should keep `borderTop`/`background:--surface` as a composer
footer (the stub already does).

### `Icon` gap
`lib/icons.tsx` has no `plus`, `clock`, `clips`, `chevD`, `pause` glyphs that SP2/SP4 will need
(prototype kept them as local `EIcon`). SP2/SP4 should define those locally in their own files
(as SP1 did with `PlusGlyph`) or the orchestrator can centralize them in `lib/icons.tsx`.
