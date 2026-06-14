# M1 Milestone — End-to-End Verification Report

**Date:** 2026-06-14
**Method:** Browser-driven (Playwright 1.60.0 + Chromium headless) against the REAL running app
(production build, `next start`, port 3000) on the LIVE local Supabase stack, with a REAL
magic-link session (Mailpit) and REAL Claude generation (`@anthropic-ai/claude-agent-sdk`
v0.3.177, `CLAUDE_CODE_OAUTH_TOKEN`, model `claude-opus-4-8`).
**Env override:** Local Supabase (`http://127.0.0.1:54321`) injected via shell env to override
the stale CLOUD creds in `.env.local` (shell env wins in Next.js). OAuth token sourced from
`.env.local` without printing it.

## Overall M1 milestone VERDICT: **FAIL** (one BLOCKER UI bug)

The **backend pipeline + judgment layer fully pass** the M1 DoD against the real app/DB/Claude.
The **Studio UI cannot render the live pipeline** because `lib/studio/useProjectPipeline.ts`
crashes the entire `/studio` page (Next.js Runtime Error) the moment a real project becomes
active — in BOTH dev and production builds. DoD step 6 (Studio renders N frame columns + N
editor clips live via Realtime) is therefore **not achievable through the UI** as shipped.

---

## Per-step results

| # | DoD step | Result | Evidence |
|---|----------|--------|----------|
| 1 | Signed-in user creates a project | **PASS** | Magic-link login (real Mailpit email → `/auth/callback` PKCE exchange → session). `POST /api/projects` → 201, real uuid issued, `clipCount=4`/`reelLengthSeconds=60` defaults. |
| 2 | Brainstorm chat → real persisted Claude reply | **PASS (backend)** | `POST /api/chat` → 201; DB `conversation_messages` has 1 user + 1 assistant row; `GET /api/chat` reload returns both (persistence). Real reply: *"POV: it's 6am and the world is still asleep — but the espresso machine isn't."* **UI render of the reply NOT visually verified — blocked by the Studio crash (see Bug 1) and the chat-input coupling (see Bug 3).** |
| 3 | Set reel length + clip count | **PASS** | Clip-count dropdown driven in the real UI (selected "4 clips"); reel length default 60s. Values flow to `POST /api/generate` body `{ reelSec:60, clipCount:4 }`. |
| 4 | Generate → real saved script + N scene descriptions | **PASS** | `POST /api/generate` → 201. REAL script persisted as assistant message (see snippet below). 4 scenes returned + persisted, correct span labels (0–15 / 15–30 / 30–45 / 45–60s). Server log: `write_script_completed`, `breakdown_scenes_completed sceneCount:4`, `generate_succeeded`. |
| 5 | Pipeline scaffolds exactly N frames + N clips (1:1:1, `source_frame_index===i`) | **PASS** | DB assert: 4 frames (`frame_index` 1..4, `batch_key` kf_01..kf_04), 4 clips (`clip_index` 1..4, `source_frame_index`===`clip_index`), 4 scenes, per-clip `duration_seconds`=15. Regenerate→6: clean **6/6/6 replace**, no duplicates, kf_01..kf_06, `source_frame_index` 1..6. |
| 6 | Studio renders N frame columns + N editor clips from real rows, live via Realtime | **FAIL** | `/studio` throws a full-screen Next.js Runtime Error at `useProjectPipeline.ts:168` the instant a real project is adopted (after Generate). Columns/editor never bind to the live rows. Reproduced in dev AND prod build. Screenshot: `/tmp/m1e2e/screens/ERROR.png`. |

### Initial Studio render (pre-crash, mock active project)
`/tmp/m1e2e/screens/01-studio-loaded.png` — the Studio shell renders correctly: projects rail,
conversation panel, composer (reel-length + clip-count dropdowns + Generate), 4-clip video
editor, and 4 frame columns (F1–F4) using the store `clipCount=4` fallback. Chat input is
disabled with placeholder "Create a project to start chatting" (see Bug 3).

---

## Actual Claude output (quality eyeball)

**Script (persisted assistant message):**
> Cozy autumn light. A barista's hands grind fresh beans — *crisp morning silence.*
> "Okay, but nobody told me autumn mornings could taste this good."
> Steam rises as a thick espresso pours — *dark gold, slow and glossy.*
> "One cup. That's the whole ritual. See you tomorrow."

**4 scenes (titles + span):** 1. The Grind (0–15s) · 2. First Impression (15–30s) ·
3. The Pour (30–45s) · 4. The Ritual (45–60s) — each with concrete, shootable visual
descriptions (subject/setting/action/framing). Quality is good and on-brief.

**Brainstorm reply (chat):** a punchy hook plus 3 tonal alternates. Usable, on-voice.

---

## Bugs found

### Bug 1 — BLOCKER: Studio crashes on real-project activation (Realtime channel re-`.on()` after `subscribe()`)
- **Where:** `lib/studio/useProjectPipeline.ts:166-196` (`.channel(...).on("postgres_changes", ...).subscribe()`), via `StudioLayout` → `StudioPage`.
- **Error (client Runtime Error, full-screen overlay):**
  `cannot add \`postgres_changes\` callbacks for realtime:project-pipeline:<uuid> after \`subscribe()\`.` (thrown at `@supabase/realtime-js/dist/main/RealtimeChannel.js:409`).
- **Root cause:** `@supabase/ssr@0.12.0` `createBrowserClient` is a **browser singleton** (returns a cached client). So `createSupabaseBrowserClient()` always returns the same Realtime socket + channel registry. When the `useProjectPipeline` effect runs a second time for the same `activeProjectId` (React StrictMode double-invoke in dev; also reproduces in the prod build when Generate adopts the real project and the effect re-runs/remounts), `supabase.channel("project-pipeline:<id>")` returns the **already-subscribed** channel by topic, and the chained `.on("postgres_changes", …)` throws — crashing the whole `/studio` tree.
- **Reproduced in:** dev (`next dev`) AND production (`next build && next start`) — NOT a StrictMode-only dev artifact.
- **Repro steps:** sign in → land on `/studio` → click Generate (adopts a real project) → page replaces with the Runtime Error overlay; frame columns + editor never bind to the live rows.
- **Impact:** Defeats DoD step 6 entirely. The real scaffold rows exist in the DB (verified), but the UI cannot display them live.
- **Suggested fix direction (NOT applied — verification only):** before re-creating the channel for a topic, remove any existing channel for it (`supabase.removeChannel`/`channel.unsubscribe`) or guard so `.on(...)` is only attached to a freshly-created, not-yet-subscribed channel; consider a ref-guard so the effect doesn't double-subscribe the singleton's channel.

### Bug 2 — FLAKY (HIGH): `writeScript` intermittently fails with `error_max_turns`
- **Where:** `lib/ai/claude.ts` `runTextQuery` uses `maxTurns: 1`.
- **Symptom:** one Generate run failed server-side with `Claude query returned error result: error_max_turns` (logged `write_script_failed` → `generate_route_failed`, 500 to the UI). Subsequent isolated reruns of the exact same prompt succeeded 6/6 (one stream showed a `rate_limit_event`).
- **Root cause (likely):** with `maxTurns: 1`, when the model emits an internal/preamble assistant turn (and/or under rate-limit backoff), the single turn is consumed before a `success` result is produced, yielding `error_max_turns`. The streams that succeeded showed `assistant, assistant, result:success` — i.e. the step sometimes needs > 1 turn.
- **Impact:** Generate (DoD step 4) is **non-deterministic** — it can hard-fail with no retry. Not a hard blocker (succeeds most of the time) but unacceptable for a reliable Generate button.
- **Suggested fix direction (NOT applied):** raise `maxTurns` (e.g. 2) for the script/scene steps and/or add a bounded retry on `error_max_turns` / rate-limit results.

### Bug 3 — MEDIUM (UX/flow coupling): cannot brainstorm before creating a real project via the UI
- **Where:** `ProjectsRail.addProject` (`lib/studio/useStudioState.ts`) creates **mock, non-uuid** project ids (`proj-<uuid>`); `ChatPanel` disables the chat input unless `activeProjectId` matches the bare-uuid pattern; only `Composer`'s Generate (`ensureRealProjectId`) ever creates a REAL project.
- **Impact:** The DoD's natural order ("create a project, **then** brainstorm, then generate") is **not achievable through the rail's "New project" button** — a brand-new user must click Generate first to bootstrap a real project before chat is enabled. The capability exists (chat works against a real project, verified at API level), but the UI ordering is inverted.
- **Note:** This is a product/flow observation, not a crash. Surfaced per Rule 7/12.

### Minor — Local Supabase redirect allow-list mismatch (config, not feature code)
- `supabase/config.toml`: `site_url = "http://127.0.0.1:3000"`, `additional_redirect_urls = ["https://127.0.0.1:3000"]` (note **https**, no `/auth/callback`, no `localhost`). The login page requests `emailRedirectTo = <origin>/auth/callback`; since it isn't allow-listed, Supabase falls back to `site_url` root, so the magic link lands on `/` instead of `/auth/callback`. The test compensated by handing the PKCE `code` to the real `/auth/callback` route. **Fix the local config** (add `http://127.0.0.1:3000/auth/callback` and the `localhost` variants to `additional_redirect_urls`) for a clean local magic-link flow.

---

## What was and wasn't visually verified
- **Visually verified (screenshots):** initial Studio render (4 columns + editor, pre-crash); the crash overlay.
- **NOT visually verified (blocked by Bug 1):** chat reply bubble in the UI; Generate populating columns/editor live; Realtime push; clip-count 4→6 live rebuild. These are **covered structurally** at the HTTP+DB layer (steps 2,4,5 + 6/6 replace all PASS against the real running server with a real session and real Claude), but the browser render of the live pipeline could not be observed because the page crashes.

## Test artifacts
- Driver scripts: `/tmp/m1e2e/e2e.js` (browser UI), `/tmp/m1e2e/api.js` (HTTP+DB).
- Screenshots: `/tmp/m1e2e/screens/01-studio-loaded.png`, `/tmp/m1e2e/screens/02-clipcount-set.png`, `/tmp/m1e2e/screens/ERROR.png`.

## Test rows created (cleanup notes — left in place)
7 test projects in local Supabase (owners are per-run anonymous magic-link users), incl. frames/clips/scenes/messages:
- `0401ccfa-…` (M1 API verify — full chat+4-scene+6-scene data), `5e8ade48-…`, `3484baba-…`,
  `8613cec6-…` (4 frames/clips/scenes), `fc657fcb-…`, `37951050-…`, `ec7a159f-…`.
- 7 messages in Mailpit (`m1-e2e-*@example.com`, `m1-api-*@example.com`).
- Supabase stack left RUNNING (per instructions). Dev/prod servers on port 3000 stopped.
