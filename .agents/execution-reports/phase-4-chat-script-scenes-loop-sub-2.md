# Execution Report — Phase 4, Sub-phase 2

**Sub-phase:** Chat API + message persistence
**Status:** SUCCESS
**Date:** 2026-06-14

## What shipped
- `POST /api/projects` — creates a `Project` owned by the **session user** (resolved
  server-side, never trusted from the body) with the locked M1 defaults (`reelLengthSeconds`
  60 / `clipCount` 4). Reuses Phase 2 `createProject`. Zod-validates an optional
  `{ projectName? }` body. 401 `ErrorResponse` when unauthenticated.
- `POST /api/chat` — Zod-validates `{ projectId (uuid), body (1–4000) }`, confirms project
  ownership, then persists the **user** message, calls `brainstormReply(conversation)`,
  persists the **assistant** reply, and returns it (`201 { message }`). Exactly two rows
  written per success. Plus `GET /api/chat?projectId=` to reload a project's messages
  (oldest-first). 401 `ErrorResponse` when unauthenticated.
- `components/studio/ChatPanel.tsx` — loads messages on active-project change
  (`GET` → `setMessagesFromDb`), and a send row (`POST` → reload). Phase 3 bubble markup +
  scoped CSS untouched (Rule 3); send affordance uses existing tokens. Only fetches when the
  active project id is a real Supabase uuid (mock rail ids are skipped).
- `lib/studio/useStudioState.ts` — dropped the mock `DEFAULT_MESSAGES` seed (`messages: []`)
  and added `setMessagesFromDb(ConversationMessage[])` mapping DB `role`/`body` →
  UI `message_role`/`message_text` (`user`→`me`, `assistant`→`ai`). The `StudioMessage`
  contract and `addMessage` are unchanged, so FrameColumns/VideoEditor/Composer still compile.

## Files touched
- `app/api/projects/route.ts` (new)
- `app/api/chat/route.ts` (new)
- `components/studio/ChatPanel.tsx` (wired data)
- `lib/studio/useStudioState.ts` (swapped mock seed + loader)
- `app/api/chat/chat.integration.test.ts` (new — DoD proof)
- `vitest.config.ts` (new — `@/` alias so route handlers import under Vitest; SP1 noted the
  missing alias. Additive; relative imports still resolve, SP1 tests unaffected.)

## Validation — PASS
- **Integration check (live local Supabase, `brainstormReply` mocked, no Claude call):**
  exercises the real `POST`/`GET` route handlers against the live DB via a service-role client
  with a stubbed session user (seeded `founder@reelsheel.test`,
  `6abae987-fb35-4447-832b-465dcee42acc`). Ran 3× consecutively, 2/2 passing each time:
  - POST → `201`, `message.role==="assistant"`, body === mock reply; row count delta **exactly +2**.
  - GET → `200`, 2 messages, `[0].role==="user"`, `[1].role==="assistant"`.
  - Unauthenticated POST → `401`, `error_code==="unauthenticated"`, `error_message`/`timestamp_utc` present.
  - Logged `{"event":"chat_post_succeeded",...,"assistantMessageId":"06277a45-..."}`.
- `npx tsc --noEmit` — PASS (exit 0)
- `npm run lint` (biome) — PASS (51 files, no fixes)
- `npm test` (with live env) — PASS (22/22). Without env — 20 passed, **2 skipped**
  (integration test `describe.skipIf` → CI-safe, fails loud only when a stack is present).
- `npm run build` (next build) — PASS; `/api/chat` and `/api/projects` registered as dynamic
  route handlers.

## Definition of done — PASS
- `POST /api/chat` inserts **exactly 2 rows** and returns assistant text — proven (row delta = 2).
- Reopening a project reloads its messages from the DB — proven via `GET` (2 rows, ordered) and
  wired in `ChatPanel` `useEffect` on `activeProjectId`.
- Unauthenticated → `401` `ErrorResponse` — proven.

## Concerns / contract notes for SP3 + SP4

**`/api/chat` contract (SP3's `/api/generate` should match):**
- `POST` body `{ projectId: uuid, body: string(1..4000) }` → `201 { message: ConversationMessage }`
  (camelCase domain object from `lib/data/messages.ts`).
- `GET ?projectId=uuid` → `200 { messages: ConversationMessage[] }` (oldest-first).
- Errors use the shared `ErrorResponse` shape: `{ error_code, error_message, fix_suggestion?,
  timestamp_utc }`. Codes used: `unauthenticated` (401), `invalid_request_body` /
  `invalid_request_query` (400), `project_not_found` (404), `chat_failed` /
  `load_messages_failed` (500).

**`/api/projects` contract:**
- `POST` body `{ projectName? }` → `201 { project: Project }`. Owner = session user; defaults
  reelLen 60 / clipCount 4 set explicitly. Same `ErrorResponse` codes.

**Auth/RLS pattern to reuse in SP3:** resolve the user with
`createSupabaseServerClient().auth.getUser()`, 401 if absent, and **pass that same
`supabaseClient` into the Phase 2 data-access functions** (they accept an optional client) so
RLS gates by owner with one cookie-bound session. Do not use the service-role client in routes.

**Store-shape changes SP3/SP4 must know:**
- `useStudioState.messages` now seeds **empty** and is hydrated by `setMessagesFromDb` — there is
  no longer a mock conversation. New action: `setMessagesFromDb(dbMessages: ConversationMessage[])`.
- `ChatPanel` only fetches when `activeProjectId` matches a UUID. The projects rail still holds
  **mock** (non-uuid) project ids (`DEFAULT_PROJECTS`); until a later sub-phase wires the rail to
  real `POST /api/projects` rows, chat stays inert for mock projects by design. SP3's Generate
  needs a real project id too — wiring `addProject`/the rail to `/api/projects` is **not** in
  SP2's scope and remains open (flagged for SP3/SP4 / a follow-up).

**Test infra:** added `vitest.config.ts` with the `@/` alias. Any future route-handler test can
now import `@/lib/...`. The integration test reads `SUPABASE_TEST_URL` /
`SUPABASE_TEST_SERVICE_ROLE_KEY` / `SUPABASE_TEST_USER_ID` from the env (injected on the CLI via
`supabase status -o env`); `.env.local` was never touched.
```
