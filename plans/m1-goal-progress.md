# Goal Progress: M1 (Studio MVP)

**Branch:** feat/m1-studio
**Started:** 2026-06-12 · **Updated:** 2026-06-14
**Mode:** full autopilot; secrets supplied at each gate

## Phases (in order)
- [x] phase-1-foundation-design-system — DONE (commit 6af2a60; 4/4 sub-phases; build+tsc+Biome PASS)
- [x] phase-2-supabase-backend-auth — DONE (commit 7787be3; 4/4; DoD/slop/CSO PASS, verified live on local Supabase)
- [ ] phase-3-studio-ui-port — PENDING (no secrets) ← **NEXT**
- [ ] phase-4-chat-script-scenes-loop — PENDING (GATE: `CLAUDE_CODE_OAUTH_TOKEN` for dev; see resume notes)

## Commits
- phase-1: 6af2a60
- (docs pivot to 4-keyframe pipeline): 4bb0a94
- (supabase scaffold): 963bc79
- phase-2: 7787be3
- (docs: judgment layer → Claude Agent SDK): 1110361

## RESUME NOTES (read after a context clear before re-running `/goal M1`)
- The plan was pivoted to the **4-keyframe pipeline** (no seam) and the **Claude Agent SDK** judgment layer.
  All plan/reference docs already reflect this (committed). Phase 3 is a pure UI port — no secrets, runs now.
- **Local Supabase stack** is the validation target (cloud `DATABASE_URL` password is stale; can't reset it).
  - Start Docker: `colima start`. Start stack: `supabase start` (config has `[analytics] enabled = false`
    for Colima). If a container is "unhealthy", just re-run `supabase start` (image-pull timeouts are transient).
  - Local connection: API `http://127.0.0.1:54321`, DB `postgresql://postgres:postgres@127.0.0.1:54322/postgres`,
    Mailpit `http://127.0.0.1:54324`. **JWT-format** keys: `supabase status -o env` (ANON_KEY / SERVICE_ROLE_KEY).
    The `sb_publishable_/sb_secret_` formats are rejected by Storage REST — use the JWT ones.
  - Migrations 0001 (schema) + 0002 (RLS + 4 private buckets) are applied locally. `lib/pipeline-math.ts`
    (+ tests), `lib/data/*`, `@supabase/ssr` auth (`/login`, `/auth/callback`, `middleware.ts`) all shipped.
  - Do NOT modify the user's `.env.local` (it holds their cloud creds); validate with inline env from
    `supabase status -o env`, like the Phase 2 sub-agents did.
- **Phase 4 gate (Claude Agent SDK):** dev needs `CLAUDE_CODE_OAUTH_TOKEN` in `.env.local` (run
  `claude setup-token` once) with `ANTHROPIC_API_KEY` **unset** (it wins if present → metered billing).
  Phase-4 SP1 uses `@anthropic-ai/claude-agent-sdk`; tests mock it. Prod ships on `ANTHROPIC_API_KEY` (ToS).
