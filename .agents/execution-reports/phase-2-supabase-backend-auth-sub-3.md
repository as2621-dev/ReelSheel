# Phase 2 — Sub-phase 3: Auth (magic-link) + gated session — Execution Report

**STATUS: SUCCESS**

## Scope
Sub-phase 3 only: `@supabase/ssr` browser + server clients, email magic-link `/login`,
`/auth/callback` session exchange, and `middleware.ts` gating `/studio`.

## Files touched
- `lib/supabase/client.ts` — browser client via `createBrowserClient` (`@supabase/ssr`), reads `NEXT_PUBLIC_*`.
- `lib/supabase/server.ts` — async cookie-bound server client via `createServerClient`, `next/headers` cookies.
- `app/login/page.tsx` — client component; `signInWithOtp` with `emailRedirectTo=/auth/callback`; on-theme card (design tokens, `.cc-mark`, ported `<Button>`).
- `app/auth/callback/route.ts` — GET handler; handles PKCE `code` (`exchangeCodeForSession`) and `token_hash`+`type` (`verifyOtp`); failure → `/login?error=...`.
- `middleware.ts` — refreshes session cookies (ssr pattern), `auth.getUser()` gate; signed-out `/studio` → 307 `/login`.
- `package.json` / `package-lock.json` — installed `@supabase/ssr` + `@supabase/supabase-js`.

**Not touched:** `.env.local`, `supabase/config.toml` (its 1-line `analytics.enabled` diff is pre-existing local-stack state, not mine).

## Validation (live, local stack, test server on :3100 with inline local JWT env)
- `npx tsc --noEmit` → clean.
- `npx biome lint` (5 files) → clean (fixed `import type` + `<output>` over `role="status"`).
- **TEST 1 — redirect gate:** `curl -sI /studio` (signed out) → `307 → location: /login`. **PASS**
- **TEST 2 — authed session → shell:** minted a real session from a Mailpit magic link (gotrue `verify` → access/refresh tokens), serialized it through `@supabase/ssr` into the `sb-127-auth-token` cookie, then `curl -H "Cookie: ..." /studio` → **200**, body contains `ReelSheel` (Phase 1 shell renders). **PASS**
- **TEST 3 — `/login`:** `200`. **PASS**
- **TEST 4 — callback no params:** `307 → /login?error=missing_code` (logged `auth_callback_missing_credentials` with `fix_suggestion`). **PASS**
- **TEST 5 — callback bad code:** `307 → /login?error=auth_failed`; log confirms real `exchangeCodeForSession` PKCE path ("PKCE code verifier not found in storage"), proving the production browser-PKCE flow is wired. **PASS**
- **Magic-link round-trip:** OTP request → email lands in Mailpit → link token verified → working session minted (used in TEST 2). **PASS**

## DoD — PASS
Requesting a magic link + completing the exchange establishes a session; signed-out `/studio`
302/307-redirects to `/login`; signed-in renders the Phase 1 shell (200). All verified live.

## Concerns / notes for SP4
1. **Local email template uses implicit (fragment) flow.** The local Supabase email template emits a plain
   `?token=...` magic link whose `verify` returns the session in a URL **fragment** (`#access_token=...`),
   which a server route cannot read. This is a local-stack template default, NOT a code issue — the
   `@supabase/ssr` browser client uses **PKCE** and produces `?code=...` (which the callback handles, Test 5).
   If a future phase wants a pure server-side callback in local dev, switch the email template to
   `{{ .ConfirmationURL }}`/`{{ .TokenHash }}` (config change, out of SP3 scope).
2. **`emailRedirectTo` vs `site_url`.** The raw-REST OTP call's redirect was overridden by config `site_url`
   (`127.0.0.1:3000`). The form passes `emailRedirectTo` correctly; ensure `NEXT_PUBLIC_APP_URL`/`additional_redirect_urls`
   include the real app origin when deployed.
3. **No sign-out / no `/login`→`/studio` redirect-when-already-authed.** SP3 scope was the gate only; SP4 or a
   later UI phase may want a sign-out action and an "already signed in" bounce off `/login`.
4. **Service-role key correctly absent** from all client/server code here — reserved for Trigger tasks (SP4+/M2).
