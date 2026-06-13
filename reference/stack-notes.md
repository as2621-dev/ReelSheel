# Reference — Stack Notes & Gotchas

**Why this exists:** the "things future-you will forget" for this exact stack — version pins, footguns, and
the one-line answers you'll otherwise re-google mid-phase.

**When to update:** when a version is pinned/bumped or a new gotcha bites.

## Versions / pins
- **Next.js 15+** (App Router), React 18+, TypeScript strict.
- **Tailwind CSS** latest + **shadcn/ui** (skinned to our tokens, not default shadcn neutral).
- **Supabase:** `@supabase/supabase-js` + `@supabase/ssr` (App-Router cookie auth — do NOT use the legacy
  `auth-helpers-nextjs`).
- **Trigger.dev:** `@trigger.dev/sdk` **v4** only. `task` / `schemaTask` / `schedules.task`. The deprecated
  `client.defineJob` from v2/v3 must not appear anywhere. Use the Trigger MCP `search_docs` for current API.
- **fal:** `@fal-ai/client` (queue API). **Remotion:** `@remotion/cli` + `@remotion/renderer` (or Lambda).
- **Anthropic:** `@anthropic-ai/sdk`.

## Claude model ids (judgment layer) — confirm latest at build time
- Latest / most capable: **Fable 5** → `claude-fable-5`.
- Also current: Opus 4.8 `claude-opus-4-8`, Sonnet 4.6 `claude-sonnet-4-6`, Haiku 4.5
  `claude-haiku-4-5-20251001`.
- Default the creative-writing steps to the latest capable model; the `/claude-api` skill is the live source
  of truth for ids, pricing, and tool-use params. Don't answer model questions from memory — check it.

## Gotchas
- **fal is async.** Never `await` a fal generation inside a Next request handler — submit to the queue from a
  Trigger task and update Supabase on completion. Inline calls will time out on Vercel.
- **Signed URLs for fal.** fal pulls reference/keyframe images by URL; Storage buckets are private → generate
  signed URLs with a TTL longer than the expected render time.
- **Service role key is server-only.** It bypasses RLS. Use it solely in Trigger tasks / server routes that
  write generation results. Never import it into a client component.
- **Realtime needs RLS that allows reads.** If the UI doesn't update, check the row's RLS read policy before
  blaming the subscription.
- **Seam off-by-one.** Clips are 1-indexed (`C1…CN`), frames 0-indexed (`F0…FN`). `clip[i].start = frame[i-1]`,
  `clip[i].end = frame[i]`. Centralize this in `lib/seam-math.ts`; never inline the arithmetic.
- **Reel ≤ 60s is a hard cap.** Enforce on stitch (sum of trimmed durations), not just in the UI dropdown.
- **Scale-to-fit frame.** The prototype is a fixed 1440×900 artboard scaled to the viewport. Decide early in
  the UI phase whether production is a true fixed artboard (faithful) or a fluid responsive desktop layout —
  the design is desktop-only either way (never mobile). Lean: fluid within the same column proportions so it
  doesn't letterbox on large monitors, but keep the exact internal dimensions from `design-language.md`.
- **Remotion render location.** `@remotion/renderer` inside a Trigger task is simplest; Remotion Lambda scales
  better but adds AWS setup. Decide in M4 (master-plan open question #3).

## Env vars (see .env.example)
- `ANTHROPIC_API_KEY`, `FAL_KEY`, `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_ANON_KEY` /
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TRIGGER_SECRET_KEY`, `TRIGGER_PROJECT_ID`,
  `NEXT_PUBLIC_APP_URL`. Razorpay keys are unused at MVP (no billing) — leave blank.

## Commands (once scaffolded)
- `npm run dev` (Next), `npx trigger.dev@latest dev` (Trigger local), `npx supabase start` (local DB),
  `npm run lint:fix` (Biome), `npx remotion studio` (preview the stitch composition).
