# Execution Report — Phase 4, Sub-phase 3

**Sub-phase:** Generate script + scenes (the Generate button)
**Status:** SUCCESS
**Date:** 2026-06-14

## What shipped

- **`POST /api/generate`** (`app/api/generate/route.ts`, new) — resolves the session user
  server-side (`createSupabaseServerClient().auth.getUser()`, 401 `ErrorResponse` if absent),
  Zod-validates `{ projectId(uuid), reelSec(int 10..60), clipCount(int 2..6) }`, confirms project
  ownership (404 if not owned), derives the *idea* from the project's persisted user turns
  (falling back to the project name), calls `writeScript(idea, reelSec, clipCount)` then
  `breakdownScenes(script, clipCount, reelSec)`, persists the script as an assistant
  `conversation_message` (one row), then **replaces** the project's scenes
  (`deleteScenesByProject` → `createScenes`) and returns `{ scenes, scriptMessage }` (201).
  The cookie-bound client is threaded into every Phase 2 data-access call (RLS by owner; no
  service-role in the route) — mirrors SP2's `/api/chat`.
- **`lib/data/scenes.ts`** — added **`deleteScenesByProject(projectId, client?)`** — a new,
  additive, **project-scoped** (`.delete().eq("project_id", projectId)`) RLS-bound helper that
  powers replace-not-duplicate on re-generate. No existing Phase 2 function signature changed.
- **`components/studio/Composer.tsx`** — wired the green Generate button: `handleGenerate`
  bootstraps a real project (`ensureRealProjectId` → `POST /api/projects` + `adoptProject`) when
  the active id isn't a uuid, then `POST /api/generate` with `{ projectId, reelSec, clipCount }`
  (`reelSec` parsed from the `reelLen` "60s" string), and surfaces returned scenes via the store.
  Renders a compact "Scenes (N)" list (index, title, span label, description) under the controls.
  Button disables + dims while generating. Existing prototype markup/tokens untouched (Rule 3).
- **`lib/studio/useStudioState.ts`** — added `scenes: Scene[]` state + `setScenes`, and an
  `adoptProject(realProjectId, projectName)` action (inserts the real uuid project into the rail
  if absent, activates it, clears prior scenes). `StudioMessage`/`StudioProject` contracts and all
  existing actions unchanged — FrameColumns/VideoEditor/ChatPanel/Composer still compile.
- **`app/api/generate/generate.integration.test.ts`** (new) — DoD proof (see Validation).

## Files touched
- `app/api/generate/route.ts` (new)
- `components/studio/Composer.tsx` (wired Generate + scene surface)
- `lib/studio/useStudioState.ts` (added `scenes`/`setScenes`/`adoptProject`)
- `lib/data/scenes.ts` (added `deleteScenesByProject`)
- `app/api/generate/generate.integration.test.ts` (new — DoD proof)

## Validation — PASS

- **Integration check (live local Supabase, `writeScript`/`breakdownScenes` mocked, no Claude
  call):** drives the real `POST` route against the live DB via a service-role client with a
  stubbed session user (`founder@reelsheel.test`, `6abae987-fb35-4447-832b-465dcee42acc`). 2/2
  passing:
  - First generate (`clipCount=4`) → `201`; response `scenes.length === 4`,
    `scriptMessage.role === "assistant"`. Persisted scenes: exactly 4, `scene_index` `[1,2,3,4]`,
    every `scene_description` non-empty. Exactly **one** assistant (script) message.
  - Second generate → `201`, still 4 scenes; DB scene count **stays 4** (replace, not 8/duplicate).
  - Unauthenticated → `401`, `error_code === "unauthenticated"`, `error_message`/`timestamp_utc`
    present.
  - Logged twice for the same projectId: `{"event":"generate_succeeded",...,"sceneCount":4,...}`.
- `npx tsc --noEmit` — PASS (exit 0)
- `npm run lint` (biome) — PASS (53 files, no fixes)
- `npm test` (live env) — PASS (24/24; SP2's 22 + these 2)
- `npm run build` (next build) — PASS; `/api/generate` registered as a dynamic route handler.

## Definition of done — PASS
- `POST /api/generate` for `clipCount=4` inserts exactly 4 `Scene` rows (`scene_index` 1–4,
  non-empty descriptions) — proven.
- Plus one script (assistant) message — proven (assistant count === 1).
- Response drives the UI — Composer `setScenes(payload.scenes)` renders the scene list.
- A second call replaces (not duplicates) — proven (count stays 4 after re-generate).

## Concerns / contract notes for SP4

**`/api/generate` request/response shape:**
- `POST` body: `{ projectId: uuid, reelSec: int 10..60, clipCount: int 2..6 }`.
- Success: `201 { scenes: Scene[], scriptMessage: ConversationMessage }` (camelCase domain
  objects from `lib/data/scenes.ts` / `lib/data/messages.ts`). `scenes` are ordered 1..N.
- Errors use the shared `ErrorResponse` shape (`{ error_code, error_message, fix_suggestion?,
  timestamp_utc }`). Codes: `unauthenticated` (401), `invalid_request_body` (400),
  `project_not_found` (404), `generate_failed` (500).

**Clean seam where SP4 appends the scaffold call:** in `app/api/generate/route.ts`, inside the
`try`, immediately **after** `createScenes(...)` resolves and **before** the `200/201`
`NextResponse.json(...)`. There is an explicit marker comment there:
`// --- SP4 insertion point: scaffold N frame + N clip rows from the persisted scenes here ... ---`.
At that point `projectId`, `clipCount`, `reelSec`, `project` (with `project.defaults`), and the
persisted `scenes` are all in scope. SP4 should append its `scaffoldPipeline(...)` call using the
same `supabaseClient` (cookie-bound, RLS). The response can then also return frames/clips if SP4
needs them, but the current `{ scenes, scriptMessage }` contract is what the Composer reads today.

**`adoptProject` store action (flagged per brief):** new
`adoptProject(realProjectId: string, projectName: string)` in `useStudioState` — adds the real
uuid project to the rail (idempotent on id), activates it, and clears `scenes`. Used by Composer's
`ensureRealProjectId` to bootstrap a real project (the rail still seeds mock non-uuid ids). The
existing typed store contract is intact (no field renamed/removed); FrameColumns/VideoEditor/
ChatPanel/Composer compile unchanged (tsc + build green).

**How scenes surface in the UI (so SP4's real-data binding stays consistent):** the route's
returned `scenes` are written to `useStudioState.scenes` via the new `setScenes` action, and the
Composer renders them as a compact list. SP4 will rebind FrameColumns/VideoEditor to the real
frame/clip rows (via the Realtime hook), at which point `useStudioState.scenes` can either feed the
scene briefs into the columns or be superseded — it's an additive store field, so SP4 can read it
or replace the surface without touching SP3's route. `setScenes` and `adoptProject(...)` both clear
stale scenes on project switch.

**`deleteScenesByProject` (replace-not-duplicate):** new, additive, **project-scoped**
(`.eq("project_id", ...)`), RLS-bound; only caller is the generate route. Re-generation deletes the
project's scenes then inserts the new N — never accumulates duplicates. No Phase 2 caller affected.

**Idea source:** the route derives the script idea from the project's persisted **user** turns
(joined), falling back to `project.projectName` when Generate is clicked before any chat. The body
intentionally does **not** carry the idea (it's reconstructed server-side from the conversation),
matching SP2's "persist all brainstorm messages" decision.
