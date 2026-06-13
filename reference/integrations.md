# Reference — Third-Party Integrations

**Why this exists:** ReelSheel orchestrates four external services. This doc captures the auth pattern,
the call shape, and the gotchas for each so a phase agent doesn't have to rediscover them. **Verify exact
model slugs / params against live docs at build time** — these can change; treat the slugs below as
starting points, not gospel.

**When to update:** when an endpoint, model slug, auth flow, or rate limit changes.

---

## fal.ai — image (Nano Banana Pro) + video (Seedance)
One provider, one key for both. **Auth:** `FAL_KEY` env var (server-side only — never ship to the client).
**SDK:** `@fal-ai/client`. **Always call from Trigger tasks**, using the **queue API** (submit → webhook or
poll), not blocking inline calls — generations take tens of seconds to minutes.

### Nano Banana Pro (keyframe images, batch)
- Purpose: generate the N+1 keyframe images from each frame's `image_prompt` + attached `reference_ids`.
- Inputs: prompt text, reference image URLs (signed Storage URLs for the attached refs), aspect ratio **9:16**.
- Batch: submit all frames as a batch / parallel queue jobs; write each `fal_request_id` to its `Frame` row;
  on completion store the image to Supabase Storage and set `image_path` + `status='done'`.
- Verify the current fal model slug for "Nano Banana Pro" (Gemini-3-Pro-Image family) at build time.

### Seedance (video clips, start+end frame)
- Purpose: generate `clip[i]` as motion **from `start_frame` (F_{i-1}) to `end_frame` (F_i)**. This start+end
  conditioning is the whole point — it makes the seam continuous.
- Inputs: start image URL, end image URL, duration (`reel_length / clip_count`), aspect ratio **9:16**, and
  optionally the scene description as a motion prompt.
- **Confirm Seedance supports explicit end-frame conditioning** in the fal endpoint you pick (Seedance 1.0 /
  Pro "image-to-video" with last-frame). This is the **riskiest-assumption** check — do the 2-clip spike in
  M3 before building the full path. If end-frame isn't supported as hoped, fallbacks: frame-overlap, or a
  Remotion crossfade across the seam.
- Per clip: write `fal_request_id`, store the MP4 to Storage, set `video_path` + `status='done'`.

### fal gotchas
- Queue jobs are async — use webhooks into a Next route (or Trigger's poll) and update Supabase; never block
  a request handler waiting for a render.
- Reference/keyframe images must be reachable URLs — generate **signed** Supabase Storage URLs with a TTL
  long enough to outlast the job.
- Cost scales with resolution × duration × clip count — surface estimated cost before a "generate all".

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
  `brainstorm`, `write-script`, `breakdown-scenes`, `author-frame-prompts`, `generate-frame`,
  `generate-clip`, `stitch-reel`, `write-captions`.
- Pattern: task receives `{ project_id, ... }`, calls fal/Anthropic, writes results + status to Supabase via
  the service role client. Configure retries; on terminal failure set `status='failed'` + `error_message`.
- `generate-frame` / `generate-clip` are fan-out friendly — "generate all" triggers one task per frame/clip.

---

## Anthropic (TypeScript SDK) — the judgment layer
- **Auth:** `ANTHROPIC_API_KEY` (server-side). SDK: `@anthropic-ai/sdk`.
- Used only for judgment steps: brainstorm reply, script, scene breakdown, frame-prompt authoring (apply the
  F0/Fk/FN blend rule in the prompt), and per-platform captions. Use **structured tool-use / JSON output** so
  results validate cleanly into the `api-contracts.md` types.
- Model: default to the latest capable Claude model at build time (see `reference/stack-notes.md` for current
  ids; the `/claude-api` skill is the live reference). Keep prompts in dedicated constants, not inline.

---

## Publishing (phased — never on the critical path)
- **MVP:** download final MP4 + show AI captions per platform to copy. No OAuth.
- **Next:** **YouTube Data API v3** `videos.insert` (OAuth 2.0, simplest approval) for direct Shorts upload.
- **Later:** **TikTok Content Posting API** and **Instagram Graph API** (`media` + `media_publish`, requires a
  Business/Creator account + Meta app review) once their developer-app reviews clear. Optionally a single
  aggregator API if direct integrations prove too slow — revisit per the master plan.
