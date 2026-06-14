# Reference — Third-Party Integrations

**Why this exists:** ReelSheel orchestrates external services across the 4-keyframe pipeline. This doc
captures the auth pattern, the call shape, and the gotchas for each so a phase agent doesn't have to
rediscover them. **Verify exact model slugs / params against live docs at build time** — these can change;
treat the slugs below as starting points, not gospel.

**Pipeline stages → services** (full spec: `reference/pipeline-skills/pipeline-workflow-spec.md`):

| Stage | Engine | Skill / script | Locked params |
|---|---|---|---|
| 1 Keyframes | **Google Gemini Batch API** | `image-prompt` (`batch_generate.py`) | `gemini-3-pro-image-preview`, 9:16, 2K, `response_modalities:[TEXT,IMAGE]` |
| 2 Clips | **fal.ai Seedance 2.0** | `seedance-2.0` (`generate_video.py`) | `bytedance/seedance-2.0/[fast/]image-to-video` (or `reference-to-video`), 9:16, 480p, 15s |
| 3 Stitch | **Remotion + FFmpeg** | Remotion composition + final mux | 1080×1920, transitions, audio overlay, loudnorm |

**When to update:** when an endpoint, model slug, auth flow, or rate limit changes.

> The two skills (`reference/pipeline-skills/`) already encapsulate prompt-writing + generation for Stages
> 1–2 as **Python** CLI scripts. The app's job is to **orchestrate** them against the Supabase pipeline
> rows, handle async/parallel execution + retries, and drive the Stage-3 render. **Open (M2/M3 decision):**
> shell out to the vendored Python scripts from a Trigger task, or port the calls to TS
> (`google-genai` + `@fal-ai/client`). Decide when M2/M3 are sliced.

---

## Stage 1 — Google Gemini Batch API (keyframe images, Nano Banana Pro)
**Auth:** `GEMINI_API_KEY` (server-side only). **Model:** `gemini-3-pro-image-preview` ("Nano Banana Pro").
**Why batch:** **50% cheaper** and async (24h SLO, usually minutes). Nano Banana / Gemini 3 Pro Image **is**
batch-compatible (Imagen/Veo are not).

- **Purpose:** generate the `N` keyframe images (one per scene/slot) from each frame's `image_prompt` +
  attached `reference_ids`. Submit **all `N` as one batch job**.
- **Inputs:** one request per keyframe, each with `response_modalities: ["TEXT","IMAGE"]`; reference images
  attached (upload via the File API → reference by URI, or inline small images as base64 parts); 9:16, 2K.
- **Reference roles:** Nano Banana Pro accepts up to **14 refs** / 5 identities and does **not** guess each
  ref's purpose — bind it explicitly in the prompt ("Use Image 1 for facial identity, Image 2 for the
  pose…"). Our `ReferenceAsset.reference_kind` (`face|pose|style|product|background|composition`) drives this.
- **Flow:** build `prompts.jsonl` (`{key:"kf_01", prompt, refs:[...]}`) → create batch on
  `gemini-3-pro-image-preview` → **persist the job name to `project.gemini_batch_name`** so polling resumes
  across restarts → poll until succeeded → decode inline image bytes → write PNG to Supabase Storage
  (`frames/`), set `frame.image_path` + `status='done'`, keyed back to each slot by request `key`.
- **Cost:** ~$0.067/image at 1K–2K batch (−50%). 4 keyframes at 2K ≈ $0.27.
- **Gotchas:** `response_modalities` must include `IMAGE`; keep inline payload <20 MB or use JSONL + File
  API; **SynthID watermark** is always present (expected, non-removable); state "9:16 vertical" in the
  prompt (config aspect alone isn't always honored).

---

## Stage 2 — fal.ai Seedance 2.0 (video clips, image-to-video)
**Auth:** `FAL_KEY` (server-side only — never ship to the client). **SDK:** `@fal-ai/client` (queue API).
**Always call from Trigger tasks** (submit → webhook or poll), never blocking inline — generations take
tens of seconds to minutes.

- **Purpose:** animate each keyframe into a clip. `clip[i]` is generated **image-to-video from
  `frame[i]`** (its single source keyframe). Clips may be generated **in parallel** (fan-out, one task each).
- **Endpoint auto-select:**
  - 1 source image, no audio → `bytedance/seedance-2.0/image-to-video` (supports optional `end_image_url`
    for a start→end-frame transition — our optional `clip.end_frame_index`).
  - source image **+ audio ref**, or multiple image/video refs → `bytedance/seedance-2.0/reference-to-video`.
  - draft/iteration → prefix `fast/` (cheaper, lower latency; **no 1080p on fast** — 480p/720p only).
- **Locked params:** `resolution:'480p'`, `duration:'15'`, `aspect_ratio:'9:16'`, `generate_audio:false`
  (compilation reel — music overlaid in Remotion; same price either way). `image_url` = signed Storage URL
  of the keyframe.
- **Per clip:** write `fal_request_id`, store the MP4 to Storage (`clips/`), set `video_path` +
  `status='done'`. On terminal failure set `status='failed'` + `error_message`; record `attempts`.
- **Draft → final:** default fast/480p; mark a clip `keeper` to re-render only it at 720p/standard.
- **Gotchas:** queue jobs are async — use webhooks/poll, never block a request handler. Reference/keyframe
  images must be reachable URLs → generate **signed** Supabase Storage URLs with a TTL longer than the
  render. **Never use the word "fast" in a prompt** (worst quality-degrading token); separate camera motion
  from subject motion; always include one lighting line + "preserve the composition and colors of the input
  image". Cost ≈ $1.62/15s clip (fast 480p); a 4-clip reel ≈ $6.5.

---

## Stage 3 — Remotion + FFmpeg (stitch + edit)
- **Remotion** (`@remotion/cli` + `@remotion/renderer`, or Lambda): assemble the `N` ordered (trimmed)
  clips in a **1080×1920 (9:16)** composition with transitions, overlay the optional music track + captions,
  render to MP4. Slot index drives clip order (`clip_0N` → position `N`).
- **FFmpeg:** final pass for loudness normalization (`loudnorm`) and container mux.
- **Render location** (master-plan open question #3): `@remotion/renderer` inside a Trigger task is simplest;
  Remotion Lambda scales better but adds AWS setup (`AWS_*` creds). Decide in M4.

---

## Supabase — data, storage, realtime, auth
- **Auth:** single user, email magic-link (lean) via `@supabase/ssr` in Next App Router. Scope every row by
  `owner_user_id` even though MVP is one user (cheap future-proofing).
- **Storage buckets:** `references/`, `frames/`, `clips/`, `reels/` (private; serve via signed URLs).
- **Realtime:** enable on `frames`, `clips`, `reels`. Client subscribes per `project_id`; Trigger writes
  status; UI updates without polling. RLS policies must allow the owner to read their rows.
- **Service role key** (`SUPABASE_SERVICE_ROLE_KEY`) is used **only** in Trigger tasks / server routes to
  write generation results — never in the browser.

---

## Trigger.dev v4 — job orchestration
- **MUST use v4 SDK** (`@trigger.dev/sdk` v4: `task`, `schemaTask`, `schedules.task`). **NEVER**
  `client.defineJob` (deprecated). Use the Trigger.dev MCP `search_docs` tool for patterns.
- Tasks (one file each, <500 lines per CLAUDE.md agent-code rule):
  `brainstorm`, `write-script`, `breakdown-scenes`, `author-frame-prompts`, `submit-keyframe-batch`,
  `poll-keyframe-batch`, `generate-clip`, `stitch-reel`, `write-captions`.
- Pattern: task receives `{ project_id, ... }`, calls Gemini-batch/fal/Anthropic, writes results + status to
  Supabase via the service-role client. Configure retries; on terminal failure set `status='failed'` +
  `error_message`. `generate-clip` is fan-out friendly — "generate all" triggers one task per clip.

---

## Claude Agent SDK (TypeScript) — the judgment layer
- **SDK:** `@anthropic-ai/claude-agent-sdk` (TS). Call `query({ prompt, options })`; constrain output to JSON
  so results validate cleanly into `api-contracts.md` types. Keep prompts in dedicated constants, not inline.
- **Auth — no key in source.** The SDK auto-inherits, in order:
  `CLAUDE_CODE_OAUTH_TOKEN` → `ANTHROPIC_API_KEY` (wins if present) → subscription OAuth from `/login`.
  - **Dev / M1 validation:** run `claude setup-token` once (interactive, 1-year token), put
    `CLAUDE_CODE_OAUTH_TOKEN` in `.env.local`, and ensure `ANTHROPIC_API_KEY` is **absent** (else it
    silently switches to metered billing). Draws from the plan's monthly Agent-SDK credit pool.
  - **Production (shipped product):** set `ANTHROPIC_API_KEY` in the deploy env → metered, ToS-compliant.
- **⚠ ToS hard boundary** (`reference/claude-agent-sdk-automation.md`): OAuth-on-Max is for **our own
  dev/automation only**. Any **end-user-triggered** ReelSheel feature **must** use a Console
  `ANTHROPIC_API_KEY` — shipping the product on Max-plan OAuth violates Anthropic's Consumer ToS.
- Used only for judgment steps: brainstorm reply, script, scene breakdown, **Nano Banana Pro image-prompt
  authoring** (Google formula + explicit ref-role assignment), **Seedance motion-prompt authoring** (6-part
  formula), and per-platform captions.
- Model: default to the latest capable Claude model at build time (see `reference/stack-notes.md`; the
  `/claude-api` skill is the live reference). Don't use `--bare` headless mode — it ignores
  `CLAUDE_CODE_OAUTH_TOKEN`.

---

## Publishing (phased — never on the critical path)
- **MVP:** download final MP4 + show AI captions per platform to copy. No OAuth.
- **Next:** **YouTube Data API v3** `videos.insert` (OAuth 2.0, simplest approval) for direct Shorts upload.
- **Later:** **TikTok Content Posting API** and **Instagram Graph API** (`media` + `media_publish`, requires
  a Business/Creator account + Meta app review) once their developer-app reviews clear.
