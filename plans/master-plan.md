# Master Plan — ReelSheel

**Date:** 2026-06-12 (updated 2026-06-14 — pivot to the 4-keyframe pipeline)
**Source brief:** documents/product-brief.md
**Design handoff:** documents/design-handoff/ (final file: `cc-studio.jsx`)
**Pipeline spec:** reference/pipeline-skills/ (`pipeline-workflow-spec.md` + `image-prompt`/`seedance-2.0` skills)
**Status:** Active

## Vision (one paragraph)
ReelSheel is a desktop web app that takes a non-technical creator from a one-sentence idea to a finished,
publishable ≤60s vertical reel without leaving the app. It does this through a chat-first, no-scroll Studio:
you brainstorm an idea, the AI writes a script and `N` scene descriptions, then the pipeline generates `N`
keyframes — one per scene — as a single **Gemini Batch** job (Nano Banana Pro, 9:16, 2K), animates each
keyframe into a 15s **image-to-video** clip (Seedance 2.0 on fal.ai, 9:16, 480p), lets you trim in a
simplistic editor, stitches the final reel (Remotion + FFmpeg), and exports an MP4 with per-platform
captions. The product's edge is making the **whole reel plan legible on one screen** — scenes, keyframes,
and clips line up 1:1 left-to-right so a non-technical creator can see and steer every beat at a glance.

## Tech stack
- **Frontend:** **Next.js 15 (App Router) + TypeScript (strict) + Tailwind CSS + shadcn/ui.** Rationale: the
  prototype is React already; porting `cc-studio.jsx` to Next keeps the component model and lets us lift the
  exact tokens from `concepts.css`. shadcn for accessible primitives (dropdowns, dialogs) under our own skin.
- **Backend / data:** **Supabase** — Postgres (relational pipeline state), Storage (reference images,
  keyframes, clips, final reel), **Realtime** (push `queued → rendering → done` to the UI with zero client
  polling), Auth (single-user email login). Rationale: founder choice; relational model fits
  project→scenes→frames→clips cleanly, and Realtime is exactly what the live-status UI needs.
- **Background jobs:** **Trigger.dev v4** (`schemaTask` / `schedules.task`, never the deprecated
  `client.defineJob`). Rationale: image/video generation and Remotion stitching are long-running and must
  survive page reloads; Trigger orchestrates the Gemini batch + fal submissions, handles retries, and writes
  status to Supabase (which fans out to the UI via Realtime).
- **AI judgment layer:** **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`, TypeScript) invoked from
  Trigger tasks / Next route handlers, using structured/JSON output for the *judgment-only* steps:
  brainstorm, script, scene breakdown, image-prompt authoring (Nano Banana Pro formula + ref-role
  assignment), motion-prompt authoring (Seedance 6-part formula), and caption writing. Deterministic work —
  slot indexing, clip↔frame mapping, durations, ripple-trim — stays in plain TypeScript (CLAUDE.md Rule 5).
  **Auth (no key in source):** the SDK auto-inherits `CLAUDE_CODE_OAUTH_TOKEN` → `ANTHROPIC_API_KEY` →
  subscription. **ToS hard boundary** (see `reference/claude-agent-sdk-automation.md`): the shipped product
  (end-user-triggered) **must** run on a Console `ANTHROPIC_API_KEY` (metered); the Max-plan OAuth token is
  permitted **only** for our own dev/automation. Same code: dev uses `CLAUDE_CODE_OAUTH_TOKEN`, prod sets
  `ANTHROPIC_API_KEY` (it wins if present).
  **Flagged deviation:** CLAUDE.md prefers Python/Pydantic AI for agent code; we choose TS to keep a single
  runtime (no separate Python service) since these are bounded structured calls, not a complex agent. Revisit
  if the judgment layer grows into multi-step tool-calling agents.
- **Image model:** **Nano Banana Pro via the Google Gemini Batch API** (`gemini-3-pro-image-preview`, 9:16,
  2K, async, 50% off — all `N` keyframes in one batch job).
- **Video model:** **Seedance 2.0 via fal.ai** (`bytedance/seedance-2.0/[fast/]image-to-video`, 9:16, 480p,
  15s — one clip animated per keyframe; optional `end_image_url` transition).
- **Stitch / render:** **Remotion** (1080×1920 composition of the trimmed clips) + **FFmpeg** (loudnorm + mux).
- **Hosting:** **Vercel** (Next.js web) + **Trigger.dev Cloud** (jobs) + **Supabase Cloud** (data/storage).
- **Languages:** TypeScript everywhere (the vendored generation scripts are Python; M2/M3 decides shell-out
  vs. TS port — see `reference/integrations.md`).

### Locked pipeline defaults (non-negotiable)
| Asset | Default |
|---|---|
| Aspect ratio (all images + video) | **9:16 vertical** |
| Keyframe resolution | **2K** |
| Video clip resolution | **480p** (fast tier; bump a single soft clip to 720p) |
| Video clip duration | **15s** |
| Clips per reel | **4** (≈ 60s) — UI allows 2–6 |
| Clip audio | **off** (`generate_audio:false`; music overlaid in Remotion) |

## Architecture (data flow)

```
                         ┌─────────────────────────────────────────────┐
                         │  Next.js (Vercel) — Studio UI                │
                         │  Projects rail · Chat panel · Pipeline/Editor│
                         └───────▲───────────────────────┬─────────────┘
              Realtime push      │                       │ user actions / chat
        (queued→rendering→done)  │                       ▼
                         ┌───────┴───────────────────────────────────────┐
                         │  Supabase                                      │
                         │  Postgres (projects, messages, scenes,         │
                         │  frames, clips, reels) · Storage · Auth        │
                         └───────▲───────────────────────┬───────────────┘
                  status writes  │                       │ enqueue
                                 │                       ▼
                         ┌───────┴───────────────────────────────────────┐
                         │  Trigger.dev v4 tasks                          │
                         │  brainstorm/script/scenes (Anthropic)          │
                         │  author-image-prompts / motion-prompts (Anthropic)
                         │  submit/poll-keyframe-batch ─► Gemini Batch API │
                         │  generate-clip   ─► fal.ai Seedance 2.0 (i2v)  │
                         │  stitch-reel     ─► Remotion + FFmpeg          │
                         │  write-captions  ─► Anthropic                  │
                         └────────────────────────────────────────────────┘
```

The client never calls Gemini/fal/Anthropic directly. It writes intent to Supabase (or calls a route that
enqueues a Trigger task); tasks do the slow work and write status back; Supabase Realtime updates the UI.

## Key design decisions
1. **Slot-keyframe data model is canonical (1:1:1).** A reel with `N` clips owns `N` scenes, `N` keyframes
   (`frames`), and `N` clips, mapped 1:1:1 by index `1..N`. `clip[i].source_frame_index = i`; the deterministic
   slot index drives every filename (`kf_0i → clip_0i → position i`). *Why:* simple, resumable, idempotent
   per slot (matches the vendored `pipeline-workflow-spec.md`). *Rules out:* the old `N+1` shared-seam model
   (a soft `end_image_url` transition remains available per clip as an optional enhancement, off by default).
2. **Status lives in the DB, not the client.** Every frame/clip/reel row has a `status` enum
   (`blank|queued|rendering|done|failed`). Trigger writes it; Realtime reads it. *Why:* survives reloads,
   no polling. *Rules out:* optimistic client-only progress that lies after a refresh.
3. **Two generation providers: Gemini Batch (images) + fal (video).** Images go to the **Google Gemini Batch
   API** (`GEMINI_API_KEY`) — Nano Banana Pro is batch-compatible, 50% cheaper, and one job covers all `N`
   keyframes. Video goes to **fal.ai Seedance 2.0** (`FAL_KEY`) — the i2v endpoint with the locked
   480p/9:16/15s params. *Why:* each provider is the right/cheapest host for its stage. *Rules out:* one
   provider for both (fal does not host the Gemini batch path; batching images there loses the 50% discount).
4. **TypeScript judgment layer via the Claude Agent SDK, not a Python agent service.** *Why:* simplicity,
   one runtime; the SDK's auth precedence lets dev run on a Max-plan OAuth token while prod uses a metered
   `ANTHROPIC_API_KEY`. *Rules out:* a separate FastAPI/Pydantic-AI deployment, and (per ToS) shipping the
   product on OAuth-on-Max. (Documented deviation from CLAUDE.md §2; see `reference/claude-agent-sdk-automation.md`.)
5. **Publishing is phased and never on the critical path.** *Why:* TikTok/IG app reviews take weeks; the
   product is valuable at "download MP4 + captions." *Rules out:* blocking MVP on platform OAuth approvals.
6. **Faithful UI port, with one documented deviation.** M1 reproduces `cc-studio.jsx` pixel-faithfully
   (tokens from `concepts.css`) — **except** the frame strip becomes `N` keyframe columns (not `N+1`) with
   `F1…FN` tags and no seam labels, to match decision #1 (Rule 7; noted in `reference/design-language.md`).

## Milestones (coarse — `/plan-phases` slices these)
- **M1 — Studio shell + chat→script.** Next app scaffolded; Supabase schema + auth; the three-column Studio
  (projects rail, chat panel, pipeline/editor) ported faithfully; chat brainstorm + AI script + `N` scene
  descriptions persisted; the pipeline scaffolds the `N`-frame / `N`-clip skeleton. *Done when:* a user
  creates a project, chats, sets length+clips, and sees a real saved script and scenes.
- **M2 — Keyframes.** Reference library (face/pose/style/product/background/composition) with upload to
  Storage; image-prompt authoring (Nano Banana Pro formula + explicit ref-role binding); **all `N` keyframes
  submitted as one Gemini Batch job** (`gemini-3-pro-image-preview`, 9:16, 2K), poll/retrieve; live status;
  redo/accept/edit per keyframe.
- **M3 — Clips (riskiest).** Seedance 2.0 image-to-video per keyframe (9:16/480p/15s, fast tier); a
  **2-clip coherence spike first** to validate that independent i2v clips from shared references read as one
  reel; then full `N`-clip generation (fan-out, parallel).
- **M4 — Editor + stitch.** Timeline with ripple trim handles + 9:16 preview; Remotion stitch (1080×1920) of
  trimmed clips + optional music overlay, then an FFmpeg loudnorm/mux pass → final ≤60s reel.
- **M5 — Export + captions.** Download final MP4; AI per-platform captions (YouTube/TikTok/IG). YouTube Data
  API direct upload as a stretch within this milestone.

## Riskiest assumption and how we test it
**Four independently-generated i2v clips (480p), each from its own keyframe, stitch into a reel that reads as
one coherent piece** — consistent character/style/setting across cuts without a shared seam. De-risked in
**M3** by a 2-clip spike: generate 2 keyframes from the *same* reference set, render both as Seedance i2v
clips, stitch them, and judge whether identity/style hold across the cut. If they drift, fallbacks (in order):
(a) re-introduce a soft seam via Seedance `end_image_url` start→end transitions between adjacent clips;
(b) stronger reference conditioning / shared style ref baked into every image prompt; (c) a Remotion crossfade
across cuts. The chosen fallback is decided before building the full `N`-clip path.

## Out of scope
Mobile; multi-user/teams; one-click publish to all platforms at MVP; voiceover/dialogue generation
(background music overlay in Remotion is in scope, AI-generated audio is not); collaborative editing;
billing/payments; the abandoned infinite-canvas UI (`reel-*.jsx`).

## Open questions for /plan-phases
1. Auth: Supabase email magic-link vs. password for the single user? (Lean magic-link.)
2. Do we persist every brainstorm message, or only the committed script + scenes? (Lean: persist all messages.)
3. Remotion render location: Trigger task with `@remotion/renderer`, or Remotion Lambda? (Decide in M4.)
4. Generation integration: shell out to the vendored Python scripts (`batch_generate.py`/`generate_video.py`)
   from a Trigger task, or port to TS (`@google/genai` + `@fal-ai/client`)? (Decide in M2/M3.)
5. Confirm exact slugs/params at build time: `gemini-3-pro-image-preview` (batch) and
   `bytedance/seedance-2.0/[fast/]image-to-video` (verify against live docs).
6. Confirm the Claude model id for the judgment layer (default to the latest capable model at build time).

## Phases

### M1 — Studio shell + chat→script
- [Phase 1](phase-1-foundation-design-system.md) — Next scaffold, design tokens/fonts, scale-to-fit shell, primitives. **(Shipped — architecture-agnostic foundation; no change for the pivot.)**
- [Phase 2](phase-2-supabase-backend-auth.md) — Schema + RLS + storage, magic-link auth, typed data-access + pipeline-math (1:1:1).
- [Phase 3](phase-3-studio-ui-port.md) — Faithful three-column Studio port (rail, composer, `N` frame columns, editor) on local state.
- [Phase 4](phase-4-chat-script-scenes-loop.md) — Chat brainstorm + AI script/scenes persisted; pipeline scaffolds `N` frames / `N` clips. **Completes M1.**

### M2–M5 (not yet sliced)
Run `/plan-phases M2` (etc.) after M1 ships to slice keyframes (Gemini Batch), clips + coherence spike
(Seedance 2.0), editor + stitch (Remotion + FFmpeg), and export + captions — now informed by the vendored
pipeline spec in `reference/pipeline-skills/`.
