# Master Plan — ReelSheel

**Date:** 2026-06-12
**Source brief:** documents/product-brief.md
**Design handoff:** documents/design-handoff/ (final file: `cc-studio.jsx`)
**Status:** Active

## Vision (one paragraph)
ReelSheel is a desktop web app that takes a non-technical creator from a one-sentence idea to a finished,
publishable ≤60s vertical reel without leaving the app. It does this through a chat-first, no-scroll Studio:
you brainstorm an idea, the AI writes a script and N scene descriptions, then the pipeline generates N+1
shared-seam keyframes (Nano Banana Pro), interpolates each clip between its start/end frames (Seedance),
lets you trim in a simplistic editor, stitches the final reel (Remotion), and exports an MP4 with
per-platform captions. The product's edge is making the **seam** — each clip's end frame is the next clip's
start frame — the visible spine of the interface, so the whole reel plan is legible on one screen.

## Tech stack
- **Frontend:** **Next.js 15 (App Router) + TypeScript (strict) + Tailwind CSS + shadcn/ui.** Rationale: the
  prototype is React already; porting `cc-studio.jsx` to Next keeps the component model and lets us lift the
  exact tokens from `concepts.css`. shadcn for accessible primitives (dropdowns, dialogs) under our own skin.
- **Backend / data:** **Supabase** — Postgres (relational pipeline state), Storage (reference images,
  frames, clips, final reel), **Realtime** (push `queued → rendering → done` to the UI with zero client
  polling), Auth (single-user email login). Rationale: founder choice; relational model fits
  project→scenes→frames→clips cleanly, and Realtime is exactly what the live-status UI needs.
- **Background jobs:** **Trigger.dev v4** (`schemaTask` / `schedules.task`, never the deprecated
  `client.defineJob`). Rationale: image/video generation and Remotion stitching are long-running and must
  survive page reloads; Trigger orchestrates fal submissions, handles retries, and writes status to
  Supabase (which fans out to the UI via Realtime).
- **AI judgment layer:** **Anthropic SDK (TypeScript)** invoked from Trigger tasks / Next route handlers,
  using structured tool-use / JSON output for the *judgment-only* steps: brainstorm, script, scene
  breakdown, frame-prompt authoring (the F0/Fk/FN blend rule), and caption writing. Deterministic work —
  seam math, clip↔frame indexing, durations, ripple-trim — stays in plain TypeScript (CLAUDE.md Rule 5).
  **Flagged deviation:** CLAUDE.md prefers Python/Pydantic AI for agent code; we choose TS to keep a single
  runtime (no separate Python service) since these are bounded structured calls, not a complex agent. Revisit
  if the judgment layer grows into multi-step tool-calling agents.
- **Image model:** **Nano Banana Pro via fal.ai** (batch keyframes).
- **Video model:** **Seedance via fal.ai** (start-frame + end-frame conditioning per clip).
- **Stitch / render:** **Remotion** (programmatic composition of the trimmed clips → final MP4).
- **Hosting:** **Vercel** (Next.js web) + **Trigger.dev Cloud** (jobs) + **Supabase Cloud** (data/storage).
- **Languages:** TypeScript everywhere.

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
                         │  frame-prompts (Anthropic)                     │
                         │  generate-frames ──► fal.ai Nano Banana Pro    │
                         │  generate-clip   ──► fal.ai Seedance (F→F)     │
                         │  stitch-reel     ──► Remotion render           │
                         │  write-captions  ──► Anthropic                 │
                         └────────────────────────────────────────────────┘
```

The client never calls fal/Anthropic directly. It writes intent to Supabase (or calls a route that enqueues
a Trigger task); tasks do the slow work and write status back; Supabase Realtime updates the UI.

## Key design decisions
1. **Seam-frame data model is canonical.** A reel with N clips owns N+1 `frames` and N `clips`. `clip[i]`
   references `start_frame = frame[i]` and `end_frame = frame[i+1]`. Frame `i` carries `role`
   (`open` | `seam` | `close`) and `source_scenes` (which scene indices its prompt blends). *Why:* this is
   the product's differentiator; encoding it in schema (not UI) keeps every stage consistent. *Rules out:*
   per-clip independent frames with no shared identity.
2. **Status lives in the DB, not the client.** Every frame/clip/reel row has a `status` enum
   (`blank|queued|rendering|done|failed`). Trigger writes it; Realtime reads it. *Why:* survives reloads,
   no polling. *Rules out:* optimistic client-only progress that lies after a refresh.
3. **fal.ai for both image and video.** *Why:* one provider, one key (`FAL_KEY`), one bill; both Nano Banana
   Pro and Seedance are hosted with queue + webhook support. *Rules out:* gluing two providers' auth/queues.
4. **TypeScript judgment layer, not a Python agent service.** *Why:* simplicity, one runtime. *Rules out:*
   a separate FastAPI/Pydantic-AI deployment for what are bounded structured LLM calls. (Documented deviation
   from CLAUDE.md §2 — revisit if agents get complex.)
5. **Publishing is phased and never on the critical path.** *Why:* TikTok/IG app reviews take weeks; the
   product is valuable at "download MP4 + captions." *Rules out:* blocking MVP on platform OAuth approvals.
6. **Faithful UI port first, behavior second.** M1 reproduces `cc-studio.jsx` pixel-faithfully (tokens from
   `concepts.css`) before wiring real generation. *Why:* the design is the spec, settled over 6 iterations.

## Milestones (coarse — `/plan-phases` slices these)
- **M1 — Studio shell + chat→script.** Next app scaffolded; Supabase schema + auth; the three-column Studio
  (projects rail, chat panel, pipeline/editor) ported faithfully; chat brainstorm + AI script + N scene
  descriptions persisted. *Done when:* a user creates a project, chats, sets length+clips, and sees a real
  saved script and scenes.
- **M2 — Frames.** Reference library (character/style/setting) with upload to Storage; frame-prompt authoring
  (F0/Fk/FN blend); per-frame + "generate all" via Nano Banana Pro on fal; live status; redo/accept/edit.
- **M3 — Clips + seam continuity (riskiest).** Seedance clip generation conditioned on start+end frames;
  a **2-clip continuity spike first** to validate seams look continuous; then full N-clip generation.
- **M4 — Editor + stitch.** Timeline with ripple trim handles + 9:16 preview; Remotion stitch of trimmed
  clips into the final ≤60s reel.
- **M5 — Export + captions.** Download final MP4; AI per-platform captions (YouTube/TikTok/IG). YouTube Data
  API direct upload as a stretch within this milestone.

## Riskiest assumption and how we test it
**Seedance start+end-frame conditioning yields continuous motion across a shared seam.** De-risked in **M3**
by a 2-clip spike: generate F0/F1/F2, render clip 1 (F0→F1) and clip 2 (F1→F2), play them back-to-back, and
judge whether the F1 seam reads as one continuous shot. If it hard-cuts, fall back options (overlap frames,
crossfade in Remotion, or a different conditioning mode) are decided before building the full N-clip path.

## Out of scope
Mobile; multi-user/teams; one-click publish to all platforms at MVP; music/voiceover/audio generation;
collaborative editing; billing/payments; the abandoned infinite-canvas UI (`reel-*.jsx`).

## Open questions for /plan-phases
1. Auth: Supabase email magic-link vs. password for the single user? (Lean magic-link.)
2. Do we persist every brainstorm message, or only the committed script + scenes? (Lean: persist all messages.)
3. Remotion render location: Trigger task with `@remotion/renderer`, or Remotion Lambda? (Decide in M4.)
4. fal model slugs/params for Nano Banana Pro batch and Seedance F→F — confirm exact endpoints in M2/M3
   (captured in `reference/integrations.md`, verify against fal docs at build time).
5. Confirm the Claude model id for the judgment layer (default to the latest capable model at build time).

## Phases

### M1 — Studio shell + chat→script
- [Phase 1](phase-1-foundation-design-system.md) — Next scaffold, design tokens/fonts, scale-to-fit shell, primitives.
- [Phase 2](phase-2-supabase-backend-auth.md) — Schema + RLS + storage, magic-link auth, typed data-access + seam-math.
- [Phase 3](phase-3-studio-ui-port.md) — Faithful three-column Studio port (rail, composer, frame columns, editor) on local state.
- [Phase 4](phase-4-chat-script-scenes-loop.md) — Chat brainstorm + AI script/scenes persisted; pipeline scaffolds N+1 frames / N clips. **Completes M1.**

### M2–M5 (not yet sliced)
Run `/plan-phases M2` (etc.) after M1 ships to slice frames, clips+seam spike, editor+stitch, and export+captions.
