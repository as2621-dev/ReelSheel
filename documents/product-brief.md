# Product Brief — ReelSheel

**Date:** 2026-06-12
**Author:** synthesized from the founder's brief + the Claude Design handoff (6 chat iterations, 2026-06-05 → 06-13)
**Status:** Active — input to `/cto`

> This brief was assembled directly from a detailed founder description and an 8-day design exploration
> (`documents/design-handoff/`). It stands in for the usual `/cmo` output so `/cto` can consume it.

## One-line pitch
ReelSheel turns a sentence into a finished, publishable vertical reel — you describe an idea, brainstorm
it with an AI, and watch it become a script, scene-by-scene keyframes, AI video clips, and a stitched
≤60s reel ready to post to YouTube Shorts, TikTok, and Instagram Reels.

## The problem
Making a short-form video today means juggling a script tool, an image generator, a video generator, and
an editor — copying prompts between five tabs and losing the thread. Existing AI video tools either give
you one clip at a time (no narrative continuity between shots) or bury you in a node graph you have to
scroll and zoom around until you're lost. There's no single surface where you can *see the whole reel's
plan at once* and drive it from idea to post.

## The user
- **Primary (MVP):** a solo creator / "teacher in a high school" type — someone with ideas and a story to
  tell but no editing skill or patience for pro tools. Desktop-only, never mobile.
- They think in **stories**, not timelines. They want to describe, approve, and publish — not operate
  software.

## The core insight (why this wins)
A reel is fundamentally **linear** (idea → script → scenes → shots → cut → post), and its one hard spatial
relationship is the **seam**: each clip's *end frame is the next clip's start frame*. ReelSheel makes that
seam the hero of the interface instead of burying it. The whole plan fits on one no-scroll desktop screen
so the user can read it, connect it, and hit go.

## How it works (the pipeline)
1. **Chat / brainstorm.** User describes the idea in the left chat panel. The AI brainstorms, aligns, then
   offers to proceed to detailed narration.
2. **Configure.** User picks **reel length** (10–60s, typically ~45s) and **number of clips** (2–6).
3. **Script → scenes.** The AI writes a short script, then breaks it into **N scene descriptions** (one per
   clip), shown for confirmation.
4. **Keyframes (the seam model).** N clips imply **N+1 keyframes** `F0…FN`:
   - `F0` opens scene 1; `Fk` is the **shared seam** between scene k and scene k+1 (end of clip k = start
     of clip k+1); `FN` closes scene N.
   - The AI writes a **frame prompt** per keyframe, blending adjacent scenes: `F0`←S1, `Fk`←Sk·S(k+1), `FN`←SN.
5. **Reference library.** A persistent library of **character / style / setting** images lives by the chat
   composer. Style is baked into prompts; character/setting can change per project. Refs auto-attach to
   every frame prompt; the user can ✕ any off an individual frame.
6. **Generate frames.** Keyframe images are generated with **Nano Banana Pro** — per-frame Play buttons,
   plus an **auto / "generate all"** option so the user doesn't click each one. States: blank → spinner →
   image. Redo / accept / request-changes / edit per frame.
7. **Generate clips.** Each clip is generated with **Seedance** (the "CDANCE 2.0" the founder named),
   conditioned on its **start frame `F(i-1)` + end frame `Fi`** so motion flows continuously across seams.
8. **Edit.** A simplistic, friendly **reel editor** — a timeline of clips with drag trim handles (move each
   clip's in/out point) and a 9:16 preview monitor. Ripple-stitch, no pro-tool clutter.
9. **Stitch.** Approved clips are stitched into the final ≤60s reel (server-side render).
10. **Export.** Download the final MP4 plus **AI-written, per-platform captions** (YouTube / TikTok /
    Instagram). One-click direct publishing is phased in after MVP.

## MVP scope (what M1 must prove)
The **Studio shell + chat → script → scenes** loop, faithfully ported from the final design
(`documents/design-handoff/cc-studio.jsx`), backed by real persistence. A user can: create a project,
brainstorm in chat, set length + clip count, and get a real AI-written script and N scene descriptions
saved to their project. Frame/clip generation, the editor, stitch, and export follow in M2–M5.

## Locked decisions
- **Image model:** Nano Banana Pro via **fal.ai** (batch).
- **Video model:** Seedance via **fal.ai** (start + end frame conditioning). One key, one bill for both.
- **Backend:** **Supabase** — Postgres + Storage + Realtime + Auth.
- **Publishing:** **Phased** — MVP = download MP4 + captions; YouTube Data API upload next; TikTok/IG after
  their developer-app reviews clear. Publishing never blocks the core product.
- **Auth:** **Single user**, simple login. Multi-user / teams deferred.
- **Aspect ratio:** always **9:16**.
- **Reel length cap:** **60s** hard max, ~45s typical.

## Riskiest assumption
That Seedance's start+end-frame conditioning produces **visually continuous** motion across a shared seam
frame — i.e. clip k ending on `Fk` and clip k+1 starting on `Fk` actually looks like one continuous shot,
not a hard cut. This is the product's differentiator and must be de-risked early (a 2-clip spike in M3).

## 90-day success metric
A non-technical user can go from a one-sentence idea to a downloaded, stitched ≤60s reel **in a single
session without leaving the app**, and rate the seam continuity as "looks intentional" on ≥3 of 4 seams.

## Out of scope (for now)
Mobile, multi-user/teams, direct one-click publishing to all platforms, audio/music/voiceover generation,
collaborative editing, the abandoned infinite-canvas UI, payment/billing.
