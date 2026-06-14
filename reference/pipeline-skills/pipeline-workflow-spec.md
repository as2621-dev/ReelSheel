# Reel Pipeline — Workflow Specification (for app design)

**Use this as the brief for designing the application's workflow.** Design only
the **pipeline, data flow, orchestration, and state** described here. **Do not
design any UI** — no screens, layouts, components, navigation, or visual/design
system. If a step would normally imply a screen, describe it as a workflow
state or API contract instead.

---

## 1. Goal

An automated, code-driven pipeline that turns a **reel concept** into a finished
**vertical short-form video**. The user supplies a rough idea (plus optional
reference images and an optional music/audio track); the system produces four
15-second video clips and stitches them into one edited reel.

**Global, non-negotiable defaults**

| Asset | Default |
|---|---|
| Aspect ratio (all images and video) | **9:16 vertical** |
| Keyframe resolution | **2K** |
| Video clip resolution | **480p** (cheapest tier; bump per-clip only if soft) |
| Video clip duration | **15 seconds** |
| Clips per reel | **4** (≈ 60s final) |

---

## 2. Stages (data flow)

The pipeline is four sequential stages plus an intake step. Each stage reads and
writes a single shared **manifest** (Section 4) so the whole run is resumable and
idempotent.

### Stage 0 — Intake / planning
- **Input:** reel concept (free text), optional reference images, optional audio
  track, optional explicit per-clip beats.
- **Work:** expand the concept into a **reel brief** and exactly **4 clip slots**.
  Each slot gets a short scene description and which reference images apply to it.
- **Output:** manifest populated with 4 slots in `planned` state.

### Stage 1 — Keyframes (image-prompt skill → Gemini Batch API)
- **Input:** the 4 clip-slot scene descriptions + their reference images.
- **Work:** for each slot, write an optimized **Nano Banana Pro** prompt
  (Google formula; explicit reference-image role assignment; 9:16; 2K). Submit all
  4 as **one Gemini Batch API job** (`gemini-3-pro-image-preview`, async, 50% off),
  poll to completion, retrieve images.
- **Output:** 4 keyframe PNGs (`kf_01..kf_04`), each linked to its slot. Slots → `keyframed`.

### Stage 2 — Clips (seedance-2.0 skill → fal.ai)
- **Input:** the 4 keyframes + each slot's motion idea + optional audio reference.
- **Work:** for each keyframe, write an optimized **Seedance 2.0** image-to-video
  prompt (6-part formula; one camera move; multi-shot allowed to fill 15s). Render
  on fal at **9:16 / 480p / 15s**. Endpoint auto-selects: `image-to-video`
  normally, `reference-to-video` when an audio reference is attached. Clips may be
  generated **in parallel**.
- **Output:** 4 MP4 clips (`clip_01..clip_04`) in slot order. Slots → `clipped`.

### Stage 3 — Stitch + edit (Remotion → FFmpeg)
- **Input:** the 4 ordered clips + optional music track + optional captions/timing
  from the brief.
- **Work:** assemble the clips in order in a **Remotion** composition at
  **1080×1920 (9:16)** with transitions between clips, overlay the music track and
  any captions, render to MP4. Run a final **FFmpeg** pass for loudness
  normalization and container mux.
- **Output:** one final reel MP4. Run → `complete`.

### Stage flow summary

| Stage | Engine | In | Out | State after |
|---|---|---|---|---|
| 0 Intake | planner | concept, refs, audio | brief + 4 slots | `planned` |
| 1 Keyframes | Gemini Batch (Nano Banana Pro) | slot descriptions + refs | 4× PNG 9:16 2K | `keyframed` |
| 2 Clips | fal Seedance 2.0 | 4 keyframes + motion + audio? | 4× MP4 9:16 480p 15s | `clipped` |
| 3 Stitch | Remotion + FFmpeg | 4 clips + music + captions | final reel MP4 | `complete` |

---

## 3. Orchestration requirements

- **Manifest is the single source of truth.** Every stage reads current state,
  does only the work not yet done, and writes results back. A run can be resumed
  after interruption from whatever state it's in.
- **Idempotent + resumable per slot.** Re-running a stage must not regenerate
  assets that already exist unless explicitly forced (`--force` / regenerate flag
  at the slot level).
- **Mixed execution models:**
  - Gemini Batch (Stage 1) is **asynchronous** — submit once, poll a job to
    completion (24h SLO; usually minutes). Persist the job name so polling can
    resume across process restarts.
  - fal Seedance (Stage 2) is **near-real-time** — submit/subscribe per clip;
    run the 4 clips **concurrently**.
  - Remotion (Stage 3) is a **render job** — local or cloud (Lambda/Cloud Run).
- **Draft → final loop.** Stage 2 defaults to the cheapest tier (fast/480p).
  Support marking individual clips as keepers to re-render at a higher tier/res
  without touching the others.
- **Retries with backoff** per external call; cap attempts; record failures on the
  slot rather than aborting the whole run.
- **Cost accumulator.** Track estimated spend per stage and per run in the
  manifest (images, clips, render). Support an optional run-level budget ceiling
  that pauses before exceeding it.
- **Deterministic mapping.** Slot index drives every filename
  (`kf_0N` → `clip_0N` → position N in the reel) so ordering is never ambiguous.
- **Credentials** via environment: `GEMINI_API_KEY` (Stage 1), `FAL_KEY`
  (Stage 2), AWS credentials if Remotion renders on Lambda (Stage 3).

---

## 4. Manifest schema (the backbone)

A single JSON object per run. Stages mutate it in place.

```json
{
  "run_id": "reel_2026_0613_001",
  "status": "planned | keyframed | clipped | complete | failed",
  "brief": {
    "concept": "<original user idea>",
    "reference_images": ["refs/face.png", "refs/style.png"],
    "audio_track": "music/track.mp3",
    "captions": []
  },
  "defaults": {
    "aspect_ratio": "9:16",
    "image_resolution": "2K",
    "video_resolution": "480p",
    "video_duration": 15,
    "video_tier": "fast",
    "generate_audio": false
  },
  "slots": [
    {
      "index": 1,
      "state": "planned | keyframed | clipped | failed",
      "scene": "<slot scene description>",
      "motion": "<what should move + camera idea>",
      "refs": ["refs/face.png"],
      "audio_ref": null,
      "image_prompt": "<filled in Stage 1>",
      "keyframe": "keyframes/kf_01.png",
      "video_prompt": "<filled in Stage 2>",
      "clip": "clips/clip_01.mp4",
      "keeper": false,
      "attempts": 0,
      "error": null
    }
  ],
  "stitch": {
    "transitions": "default",
    "music_track": "music/track.mp3",
    "final": "out/reel_2026_0613_001.mp4"
  },
  "cost": { "images_usd": 0, "clips_usd": 0, "render_usd": 0, "total_usd": 0 },
  "jobs": { "gemini_batch_name": null }
}
```

---

## 5. External services & skills (where they plug in)

| Stage | Service | Skill / module | Key params locked by defaults |
|---|---|---|---|
| 1 | Google Gemini Batch API | `image-prompt` skill (`batch_generate.py`) | `gemini-3-pro-image-preview`, 9:16, 2K, `response_modalities:[TEXT,IMAGE]` |
| 2 | fal.ai Seedance 2.0 | `seedance-2.0` skill (`generate_video.py`) | `bytedance/seedance-2.0/[fast/]image-to-video` or `reference-to-video`, 9:16, 480p, 15s |
| 3 | Remotion + FFmpeg | Remotion composition + final mux | 1080×1920, transitions, audio overlay, loudnorm |

The two skills already encapsulate prompt-writing + generation for Stages 1–2.
The app's job is to **orchestrate** them against the manifest, handle async/parallel
execution and retries, and drive the Stage-3 render.

---

## 6. Explicitly out of scope

- Any user interface, screens, layouts, components, navigation, theming, or design
  system.
- Account systems, billing UI, dashboards.

Design the **workflow, orchestration, state model, and data contracts** only.
