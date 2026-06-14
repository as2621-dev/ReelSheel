# M1 E2E Remediation — Fix Report

**Date:** 2026-06-14
**Branch:** `feat/m1-studio`
**Scope:** Surgical fixes for the 4 bugs in `.agents/execution-reports/m1-e2e.md` (3 feature + 1 config). No feature expansion (Rule 3). Not committed — orchestrator commits + re-runs e2e.

## STATUS: SUCCESS

---

## Bug 1 — BLOCKER (FIXED): Studio crash on real-project activation
**File:** `lib/studio/useProjectPipeline.ts`

**Root cause:** `createSupabaseBrowserClient()` (`@supabase/ssr`) is a process singleton, and the channel topic was STABLE (`project-pipeline:<uuid>`). When the effect re-ran for the same project (StrictMode mount→cleanup→mount, or `adoptProject` flipping `activeProjectId` + `hasActiveProject` near-simultaneously), the async `removeChannel` hadn't finished, so `supabase.channel(sameTopic)` returned the STILL-REGISTERED, already-`.subscribe()`d channel. The fresh `.on("postgres_changes", …)` calls then threw `cannot add postgres_changes callbacks after subscribe()`, crashing the whole `/studio` tree.

**Fix:** Added a module-scope monotonic counter `channelNonceCounter`. Each effect run increments it and builds a per-effect-unique topic `project-pipeline:${activeProjectId}:${channelNonceCounter}`, guaranteeing a brand-new, never-subscribed channel every run — so `.on()` is always attached before `.subscribe()`. The per-effect cleanup still `removeChannel`s exactly that instance; the `isActive` stale-result guard and the slot-sorted upsert/delete logic are untouched.

**Confirmation by code:** The `.on().on().subscribe()` chain is constructed once per effect run on the freshly-created `channel`; there is no path that calls `.on()` after `.subscribe()`. A unique nonce means `supabase.channel(topic)` can never return a previously-subscribed instance.

## Bug 2 — HIGH (FIXED): `error_max_turns` flaky Generate hard-fail
**Files:** `lib/ai/claude.ts`, `lib/ai/ai.test.ts`

**Root cause:** `maxTurns: 1` — when the model emitted a preamble assistant turn (or under rate-limit backoff), the single turn was consumed before a `success` result, yielding `error_max_turns` with no retry → 500 on writeScript.

**Fix (both belt + suspenders):**
- Raised `maxTurns` to `QUERY_MAX_TURNS = 4` (small headroom).
- Extracted `drainTextQueryOnce()` (returns `{ok:true,text}` or `{ok:false,subtype}`), and wrapped it in a bounded retry loop (`QUERY_MAX_RETRIES = 2` → up to 3 attempts) that retries only TRANSIENT subtypes (`error_max_turns`); any non-transient subtype throws immediately (Rule 12). Exhausted transient retries also throw loud. Added `logger.warn(<event>_retrying, …)` per retry with `fix_suggestion`.
- Public signatures (`brainstormReply` / `writeScript` / `breakdownScenes`) unchanged — SP2/SP3 imports intact.
- Tests: existing DoD assertions kept (validated `Scene[]` of length clipCount; Zod rejects malformed/wrong-count; non-success throws). Added two retry tests (transient-then-success → 2 calls; persistent transient → throws `/error_max_turns/` after 3 calls). Used `mockImplementation` so a fresh generator is returned each attempt.

## Bug 3 — MEDIUM (FIXED): rail "New project" made mock non-uuid projects → chat disabled
**Files:** `lib/studio/createRealProject.ts` (new shared helper), `components/studio/ProjectsRail.tsx`, `components/studio/Composer.tsx`

**Root cause:** `ProjectsRail` called the store's `addProject` (mock `proj-<uuid>` ids); chat is gated on the bare-uuid pattern, so a fresh project couldn't be chatted into. Only Composer's Generate ever created a real project — inverting the DoD order (create → chat → generate).

**Fix:** Lifted Composer's bootstrap into a shared `createRealProject(projectName?)` helper: `POST /api/projects` → `useStudioState.getState().adoptProject(realId, name)` → returns the uuid (or `null` + logged `fix_suggestion` on failure, no crash). 
- `ProjectsRail` "New project" now calls the helper (with `isCreating` guard + "Creating…" label), yielding a REAL uuid project that's adopted active → chat enabled immediately. Styling/markup preserved (only the label/cursor/opacity reflect the loading state).
- `Composer.ensureRealProjectId` now reuses the same helper instead of duplicating the fetch+adopt (Rule 2). Removed its now-unused `adoptProject`/`Project` imports.
- The `/api/projects` route already accepts optional `{ projectName }` (verified). Store contract unchanged — `FrameColumns`/`VideoEditor`/`Composer`/`ChatPanel` all still build.

> Note: the initial default active project is still a mock rail entry on a brand-new session (kept, per the brief's "creating one on first New-project click OR lazily on first generate is acceptable"). Chat is enabled the moment the user clicks "New project" OR Generate bootstraps. `/studio` still renders for a brand-new session and does not crash if the create call is pending/fails (helper returns `null`, logs).

## Bug 4 — Minor (FIXED): magic-link redirect allow-list
**File:** `supabase/config.toml`

Replaced `additional_redirect_urls = ["https://127.0.0.1:3000"]` (https, no callback) with the exact `emailRedirectTo` targets: `http://127.0.0.1:3000`, `http://127.0.0.1:3000/auth/callback`, `http://localhost:3000`, `http://localhost:3000/auth/callback`. Local-dev config only. (Requires `supabase stop && supabase start` / config reload to take effect — orchestrator's local stack.)

---

## Validation
| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS** (clean) |
| `npm run lint` (biome) | **PASS** (57 files, 0 issues) |
| `npm test` (vitest) | **PASS** (22 passed, 5 skipped — live integration tests skip without env, expected) |
| `npm run build` | **PASS** (`/studio` 12.2 kB, all 11 routes built) |

## Files touched
- `lib/studio/useProjectPipeline.ts` (Bug 1)
- `lib/ai/claude.ts` (Bug 2)
- `lib/ai/ai.test.ts` (Bug 2 — retry tests)
- `lib/studio/createRealProject.ts` (Bug 3 — new shared helper)
- `components/studio/ProjectsRail.tsx` (Bug 3)
- `components/studio/Composer.tsx` (Bug 3 — reuse helper)
- `supabase/config.toml` (Bug 4)

## Residual risk for the re-run e2e
- **Bug 1** is reasoned-correct by code but not browser-proven headless here — the orchestrator's browser e2e is the real proof. Watch for any OTHER stable-topic channel created elsewhere (none found in this hook; it's the only `supabase.channel(...)` in the studio path).
- **Bug 2** retry adds up to 2 extra `query()` calls on a genuinely transient `error_max_turns`; under sustained rate limiting it will eventually throw (loud), which is correct but still surfaces a 500 to the UI after 3 attempts. Expected to be rare with `maxTurns: 4`.
- **Bug 3**: the seeded mock projects still appear in the rail (clicking them keeps chat disabled — they're non-uuid). Only "New project" / Generate create real ones. The DoD path (New project → brainstorm → generate) now works in order; pre-seeded mock rows are cosmetic legacy. If the orchestrator wants a fully-clean rail, that's a separate (out-of-scope) change.
- **Bug 4**: requires a Supabase config reload to apply on the running local stack.
