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
- **Gemini (image, Stage 1):** Google Gen AI SDK `@google/genai` (or the Python `google-genai` used by the
  vendored `batch_generate.py`). Model `gemini-3-pro-image-preview` ("Nano Banana Pro") via the **Batch API**.
- **fal (video, Stage 2):** `@fal-ai/client` (queue API). Model `bytedance/seedance-2.0/[fast/]image-to-video`
  (or `reference-to-video`).
- **Remotion + FFmpeg (stitch, Stage 3):** `@remotion/cli` + `@remotion/renderer` (or Lambda); FFmpeg
  (`ffmpeg` / `fluent-ffmpeg`) for the final `loudnorm` + mux pass.
- **Claude Agent SDK (judgment layer):** `@anthropic-ai/claude-agent-sdk`. Auth auto-inherits
  `CLAUDE_CODE_OAUTH_TOKEN` → `ANTHROPIC_API_KEY` → subscription (no key in source). Dev uses the OAuth
  token (`claude setup-token`); prod must set `ANTHROPIC_API_KEY` (ToS — see
  `reference/claude-agent-sdk-automation.md`).

## Claude model ids (judgment layer) — confirm latest at build time
- Latest / most capable: **Fable 5** → `claude-fable-5`.
- Also current: Opus 4.8 `claude-opus-4-8`, Sonnet 4.6 `claude-sonnet-4-6`, Haiku 4.5
  `claude-haiku-4-5-20251001`.
- Default the creative-writing steps to the latest capable model; the `/claude-api` skill is the live source
  of truth for ids, pricing, and tool-use params. Don't answer model questions from memory — check it.

## Gotchas
- **Gemini Batch is async.** Stage 1 submits one batch job for all `N` keyframes; **persist
  `project.gemini_batch_name`** and poll until succeeded (24h SLO, usually minutes) — don't block a request.
  `response_modalities` must include `IMAGE`; SynthID watermark is always present; state "9:16 vertical" in
  the prompt itself.
- **fal is async.** Never `await` a fal (Seedance) generation inside a Next request handler — submit to the
  queue from a Trigger task and update Supabase on completion. Inline calls will time out on Vercel.
- **Signed URLs for generation.** Both Gemini (refs) and fal (keyframe `image_url`) pull images by URL;
  Storage buckets are private → generate signed URLs with a TTL longer than the expected render time.
- **Service role key is server-only.** It bypasses RLS. Use it solely in Trigger tasks / server routes that
  write generation results. Never import it into a client component.
- **Realtime needs RLS that allows reads.** If the UI doesn't update, check the row's RLS read policy before
  blaming the subscription.
- **Slot index is the spine.** `scenes`/`frames`/`clips` are all 1-indexed `1..N` and map **1:1:1**:
  `clip[i].source_frame_index === i`; filenames `kf_0i → clip_0i → position i`. No `N+1`, no shared seam.
  Centralize the arithmetic in `lib/pipeline-math.ts`; never inline it.
- **Seedance prompt rules.** Never use the word **"fast"** in a prompt (worst quality-degrading token);
  keep camera motion separate from subject motion; always add one lighting line + "preserve the composition
  and colors of the input image". Locked: 9:16 / 480p / 15s / `generate_audio:false`.
- **Reel ≤ 60s is a hard cap.** Enforce on stitch (sum of trimmed durations), not just in the UI dropdown.
- **Scale-to-fit frame.** The prototype is a fixed 1440×900 artboard scaled to the viewport. Decide early in
  the UI phase whether production is a true fixed artboard (faithful) or a fluid responsive desktop layout —
  the design is desktop-only either way (never mobile). Lean: fluid within the same column proportions so it
  doesn't letterbox on large monitors, but keep the exact internal dimensions from `design-language.md`.
- **Remotion render location.** `@remotion/renderer` inside a Trigger task is simplest; Remotion Lambda scales
  better but adds AWS setup. Decide in M4 (master-plan open question #3).

## Env vars (see .env.example)
- `CLAUDE_CODE_OAUTH_TOKEN` (judgment layer, **dev**) **or** `ANTHROPIC_API_KEY` (judgment layer, **prod**;
  do NOT set both in the same env — the API key wins, switching to metered billing), `GEMINI_API_KEY`
  (image, M2), `FAL_KEY` (video, M3), `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_ANON_KEY` /
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `TRIGGER_SECRET_KEY`,
  `TRIGGER_PROJECT_ID`, `NEXT_PUBLIC_APP_URL`. Razorpay keys are unused at MVP (no billing) — leave blank.

## Commands (once scaffolded)
- `npm run dev` (Next), `npx trigger.dev@latest dev` (Trigger local), `npx supabase start` (local DB),
  `npm run lint:fix` (Biome), `npx remotion studio` (preview the stitch composition).
