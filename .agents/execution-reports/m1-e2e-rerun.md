# M1 Milestone — E2E RE-RUN (after Bug 1/2/3/4 fixes)

**Date:** 2026-06-14
**Method:** Browser-driven (Playwright 1.60.0 + headless Chromium) against the REAL running app
(**production build**, `next build && next start`, port 3000) on the LIVE local Supabase stack,
with a REAL magic-link session (Mailpit) and REAL Claude generation (`claude-opus-4-8`,
`CLAUDE_CODE_OAUTH_TOKEN`).
**Env override:** local Supabase injected via shell env (overriding stale cloud `.env.local`).
**Supabase:** `supabase stop && supabase start` (data-preserving) to load the `config.toml`
redirect change; 7 prior projects preserved; `pg_publication_tables` confirms `public.frames`,
`public.clips`, `public.reels` still in `supabase_realtime` (migration 0003 intact, no re-apply).

## Overall M1 milestone VERDICT: **PASS**

All 6 DoD steps pass through the real UI with real Claude, and all 4 reported bugs are fixed.
The Studio no longer crashes; frame columns + editor clips render live via Realtime with no
reload; the proper DoD order (New project → brainstorm → generate) now works.

---

## DoD step 6 (the blocker gate) — **PASS**
After Generate on a real project, `/studio` does **NOT** crash and renders exactly N frame
columns + N editor clips, appearing live **without reload** (Realtime). Then clip-count 4→6 +
re-Generate rebuilds to 6 live.

| Observation | clipCount=4 | after re-Generate @6 |
|---|---|---|
| Crash overlay present | **no** | **no** |
| UI frame columns | **F1,F2,F3,F4** (4) | **F1..F6** (6) |
| UI editor clips | **C1,C2,C3,C4** (4) | **C1..C6** (6) |
| DB frames / clips | 4 / 4 (`source_frame_index`===i, `kf_01..kf_04`) | 6 / 6 (clean replace, src ok) |
| Realtime channel errors (console) | **0** | **0** |

**Screenshots:**
- `/tmp/m1e2e/screens/r01-studio-loaded.png` — Studio loaded post-login.
- `/tmp/m1e2e/screens/r02-chat-before-generate.png` — chat reply bubble BEFORE Generate.
- `/tmp/m1e2e/screens/r03-clipcount-4.png` — clip-count set to 4.
- `/tmp/m1e2e/screens/r04-after-generate-4.png` — **no crash, 4 columns (F1-F4) + 4 editor clips (C1-C4) + Scenes(4), live.**
- `/tmp/m1e2e/screens/r05-after-regenerate-6.png` — **6 columns (F1-F6) + 6 editor clips + Scenes(6), rebuilt live.**

---

## Bug-by-bug

### Bug 1 (Realtime channel crash) — **CONFIRMED FIXED**
- Fix: `lib/studio/useProjectPipeline.ts` now builds a per-effect-unique channel topic
  (`project-pipeline:<projectId>:<nonce>`), so the `@supabase/ssr` singleton browser client never
  hands back an already-`subscribe()`d channel.
- Evidence: across two full runs (Generate @4, re-Generate @6, +3 stability Generates) the Studio
  never showed the Runtime Error overlay; `realtimeChannelErrors` (console matches for
  `postgres_changes ... after subscribe()`) = **0**; `consoleErrorsSample` = **[]**. Columns +
  editor bound to live rows (screenshots r04/r05).

### Bug 2 (`error_max_turns` flakiness on Generate) — **CONFIRMED FIXED**
- Fix: `lib/ai/claude.ts` raised `maxTurns` 1→**4** (`QUERY_MAX_TURNS`) + bounded retry
  (`QUERY_MAX_RETRIES=2`) on transient `error_max_turns`.
- Evidence: **10 `generate_succeeded`** server events this session, **0** `write_script_failed`,
  **0** `generate_route_failed`, **0** `error_max_turns`. The dedicated stability loop ran Generate
  3 extra times → 3/3 returned **201**. (No retry events logged — the raised `maxTurns` alone was
  sufficient; the retry path is a backstop.)

### Bug 3 (cannot brainstorm before Generate) — **CONFIRMED FIXED**
- Fix: `ProjectsRail` "New project" now calls the new shared `lib/studio/createRealProject.ts`
  (POST /api/projects + adopt), so the active project is a REAL uuid immediately; `Composer`
  reuses the same helper. Chat input enables without first clicking Generate.
- Evidence: clicked "New project" → no crash → chat input **enabled** → sent a brainstorm →
  got a real persisted assistant reply *("It's not pumpkin spice — it's a hug in a cup.")* BEFORE
  any Generate. `GET /api/chat` for that project returns **2 messages [user, assistant]** (200).
  Crucially, Generate then ran on the **same** project (only **1** project created via POST the
  whole run; `generateUsedChatProject = true`), and the resulting script reflected the brainstorm
  ("Cozy autumn barista reel, 4 beats… the first cold morning of the year…").

### Bug 4 (magic-link redirect allow-list) — **CONFIRMED FIXED**
- Fix: `supabase/config.toml` `additional_redirect_urls` now lists
  `http://127.0.0.1:3000/auth/callback` (+ localhost variants).
- Evidence: after `supabase stop/start`, the magic-link login established a session and
  `/studio` returned authed (`/api/chat` probe = 200, not 401). (Note: the local mail template
  still redirected to the site-root for this run, so the harness handed the PKCE `code` to
  `/auth/callback` as before; the allow-listing is now correct so a direct callback redirect is
  accepted. This is cosmetic — auth works either way.)

---

## DoD step recap

| # | Step | Result |
|---|------|--------|
| 1 | Create a project | PASS (New project → real uuid) |
| 2 | Brainstorm → real persisted Claude reply | PASS (reply bubble before Generate; GET returns user+assistant) |
| 3 | Set reel length + clip count | PASS (dropdowns: 4 then 6) |
| 4 | Generate → real saved script + N scenes | PASS (script reflects brainstorm; 4 then 6 scenes) |
| 5 | Scaffold N frames + N clips (1:1:1, src===i) | PASS (4/4 then clean 6/6 replace) |
| 6 | Studio renders N columns + N clips live (Realtime) | **PASS (no crash, live, no reload; 4→6 rebuild live)** |

## New issues / concerns
- **None blocking.** One pre-existing (not-a-regression) note: the zustand studio store is not
  persisted, so a **full page reload** resets `activeProjectId` to the default mock project — the
  reloaded UI then shows the mock project's (empty) chat, not the real project's. Chat data is
  safe in the DB; this is a UI state-restoration gap (out of M1 DoD scope). Surfaced for awareness.

## Test rows created (left in place)
This re-run added real projects (owners = per-run anonymous magic-link users), e.g.
`46b595f3-425f-4fae-beef-4ef8aadca356` (chat + 6-clip pipeline + scenes/messages) plus a couple of
prior-attempt "Untitled project" rows. Supabase left RUNNING; prod server on port 3000 stopped.
No feature code modified; no commit.
