---
name: seedance-2.0
description: >-
  Generate image-to-video clips with ByteDance Seedance 2.0 on fal.ai. Use when
  the user has a reference image (a keyframe / still) plus a rough idea of the
  motion and wants a finished video clip — e.g. "animate this image", "turn this
  keyframe into a clip", "make a Seedance i2v", "generate the reel clips from
  these stills". Takes a reference image, an optional rough scene/motion idea,
  and an OPTIONAL audio reference, then writes a Seedance-optimized prompt using
  the 6-part formula and renders the clip via the correct fal endpoint
  (image-to-video, or reference-to-video when audio/extra refs are present).
  Defaults: 9:16 vertical, 480p, 15 seconds.
---

# Seedance 2.0 — Image-to-Video Prompt + Render Skill

Turn a still keyframe into a motion clip. This skill does two jobs:

1. **Write the prompt** — convert a rough motion idea into a Seedance-optimized
   prompt using the formula below.
2. **Render the clip** — call the right fal.ai endpoint with the right
   parameters and return/download the MP4.

> Pipeline position: this is **Stage 2**. Upstream, keyframes come from Nano
> Banana Pro (via the `image-prompt` skill + Gemini batch). Downstream, the
> rendered clips are stitched in Remotion (Stage 3).
>
> **Locked defaults for this pipeline: 9:16 · 480p · 15s · 4 clips per reel.**
> 480p is the cheapest tier and the right choice for drafting and for
> social-first compilation reels. Bump keepers to 720p only if a clip is
> visibly soft after the Remotion downscale.

---

## When to use

Trigger this skill when **all** of these are roughly true:
- There is a **source image** (URL or local file) to animate.
- The user wants **motion/video**, not a still edit.
- They've given a **rough idea** of what should move and how the camera behaves
  (or want this skill to infer it from the image).

If there is **no** source image and the user wants pure text→video, use the
`bytedance/seedance-2.0/text-to-video` endpoint with the same prompt formula.

---

## Step 1 — Write the prompt (the 6-part formula)

Seedance is a reasoning video model: it rewards **plain-language direction**, not
tag soup. Target **60–100 words**. Order matters — lead with the most important
element.

```
Subject  →  Action  →  Environment  →  Camera  →  Style  →  Constraints
```

| Part | What goes here | Image-to-video note |
|---|---|---|
| **Subject** | Who/what is in frame | DON'T re-describe appearance — the image carries it. Just name it ("the man", "the cat"). |
| **Action** | The motion: what moves, how | Use rhythmic adverbs: *slowly, smoothly, gradually*. One clear action. |
| **Environment** | What happens in the setting | Ambient motion: drifting steam, swaying leaves, flickering neon. |
| **Camera** | ONE primary camera move | Pick one from the table below. Never blend camera + subject motion into one verb. |
| **Style** | Mood / lighting / look | **One lighting line is the highest-leverage sentence.** Add "preserve the composition and colors of the input image." |
| **Constraints** | Negative prompt | For people: "avoid jitter, warping, extra fingers, bent limbs." |

At 15s you have room for **multi-shot** clips — exploit it. Label cuts so the
model paces the full duration: `Shot 1: ... Cut to Shot 2: ... Cut to Shot 3:`.
This is ideal for "Top 5"-style beats inside a single generation.

### Camera move vocabulary (pick ONE per shot)

| Move | Phrase to use |
|---|---|
| Push in | "slow dolly in" / "gentle push-in toward the subject" |
| Pull out | "slow dolly out" / "camera pulls back to reveal" |
| Pan | "smooth pan left/right" |
| Tracking | "tracking shot following the subject" |
| Orbit | "slow orbit around the subject" |
| Crane / aerial | "rising crane shot" / "slow aerial descent" |
| Handheld | "subtle handheld micro-shake, eye-level" |
| Fixed | "locked-off static frame" |

### Hard rules (these move quality the most)

1. **Never use the word "fast."** It is the single most quality-degrading token.
   Use "swift," "brisk," or restructure.
2. **Separate camera motion from subject motion.** "The man waves as the camera
   pushes in" — not "the camera waves in."
3. **One lighting description beats five adjectives.** Always include it.
4. **Use technical English, not film jargon.** No fps, mm, f-stops, ISO.
5. **Multi-shot inside one clip:** label cuts (`Shot 1: ... Cut to Shot 2:`) or
   anchor with time (`At 6 seconds, ...`). Essential for using the full 15s well.

### Audio reference (optional)

If the user provides an **audio file**, reference it in the prompt and the skill
routes to the `reference-to-video` endpoint:

- Refer to inputs as **`@Image1`**, **`@Audio1`** in the prompt text. (fal also
  accepts the `[Image1]` bracket form; `@` is the official syntax.)
- Example line: *"Use @Audio1 as the rhythmic foundation; sync the camera
  push-in and any cuts to the beat."*
- Constraints: MP3 (preferred) or WAV, **≤15s combined across all audio**,
  ≤15 MB each. **Keep it ≤8s for tight sync** — sync degrades past ~10s.

### Native generated audio

Seedance generates synchronized audio (SFX/ambience/dialogue) **for free in the
same pass**; the price is identical whether `generate_audio` is on or off.
- For **compilation reels** where you overlay your own music + captions in
  Remotion later → render with `--no-audio` (clean video; `generate_audio:false`).
- For **standalone clips** that should ship with sound → leave audio on (default).

---

## Step 2 — Choose the endpoint

The skill auto-selects:

| Inputs | Endpoint | Why |
|---|---|---|
| 1 source image, no audio | `bytedance/seedance-2.0/image-to-video` | Simplest, cheapest path. Supports `end_image_url` for start→end-frame transitions. |
| Source image **+ audio ref**, or **multiple** image/video refs | `bytedance/seedance-2.0/reference-to-video` | Only this endpoint accepts `audio_urls` / multi-`image_urls` / `video_urls`. |
| Draft / iteration pass | prefix with `fast/` → `…/fast/image-to-video` | Lower latency + cheaper, same schema. **Note: fast tier has no 1080p** (480p/720p only). |

**Tier strategy:** draft on **`fast` + 480p**, lock the prompt, keep finals at
**480p** too unless a clip needs more detail — then re-render that one at 720p.

---

## Step 3 — Parameters

Common to all endpoints:

| Param | Values | Default here | Notes |
|---|---|---|---|
| `prompt` | string | — | The 6-part prompt. Use `@Image1`/`@Audio1` on reference endpoint. |
| `resolution` | `"480p"` \| `"720p"` \| `"1080p"` | **`480p`** | 1080p is **standard-tier only**. 480p valid on both tiers. |
| `duration` | `"4"`–`"15"` or `"auto"` | **`"15"`** | String. `"auto"` lets the model pick (tends longer for multi-shot). |
| `aspect_ratio` | `9:16`, `16:9`, `1:1`, `4:3`, `3:4`, `21:9`, `auto` | **`"9:16"`** | Generate vertical natively — don't crop later. |
| `generate_audio` | bool | `true` | Same price either way. `false` for clean compilation clips. |

`image-to-video` only:

| Param | Values | Notes |
|---|---|---|
| `image_url` | URL / data-URI | Source/first frame. |
| `end_image_url` | URL / data-URI | Optional end frame → smooth start→end transition. |

`reference-to-video` only:

| Param | Values | Notes |
|---|---|---|
| `image_urls` | array (≤9) | Referenced as `@Image1…@Image9`. |
| `video_urls` | array (≤3) | `@Video1…`. ~480–720p, ≤15s combined, ≤50 MB total. Video inputs get a 0.6× price multiplier. |
| `audio_urls` | array (≤3) | `@Audio1…`. MP3/WAV, ≤15s combined, ≤15 MB each. |

Limit: **total files across all modalities ≤ 12**; reference-to-video requires
**at least one image or video** reference.

**Output:** `result.data.video.url` (JS) / `result["video"]["url"]` (Python),
plus `seed`.

---

## Step 4 — Run it

Use the bundled script (`scripts/generate_video.py`). It uploads local files,
selects the endpoint, submits, polls, and downloads the MP4. Defaults already
match this pipeline (9:16 · 480p · 15s · fast tier · no source audio).

```bash
export FAL_KEY="..."        # required

# Draft / produce a clip with the pipeline defaults (9:16, 480p, 15s, fast, clean video)
python scripts/generate_video.py \
  --image keyframes/kf_01.png \
  --prompt "The man slowly turns to face the camera, breath fogging in cold air. Snow drifts in the background. Slow push-in, eye-level. Cold blue dawn light, cinematic. Preserve the composition and colors of the input image. Avoid jitter and warping." \
  --no-audio \
  --out clips/clip_01.mp4

# Bump a single soft clip to 720p standard
python scripts/generate_video.py \
  --image keyframes/kf_01.png --prompt "<locked prompt>" \
  --resolution 720p --tier standard \
  --out finals/clip_01.mp4

# With an audio reference (auto-routes to reference-to-video)
python scripts/generate_video.py \
  --image keyframes/kf_03.png --audio beats/hit.mp3 \
  --prompt "@Image1 reacts in surprise. Use @Audio1 as the rhythmic foundation; sync the camera push-in and the cut to the beat. Warm key light, punchy. Avoid warping." \
  --out clips/clip_03.mp4
```

To produce a reel, loop the call over a manifest of `{image, prompt}` pairs and
write each `out` path back to the manifest for the Stage-3 (Remotion) stitch.

---

## Cost & time (per clip, fal.ai)

Billing uses tokens = `(width × height × duration × 24) / 1024`, charged at
**$0.014 / 1000 tokens** (standard) or **$0.0112 / 1000 tokens** (fast). Published
per-second rates exist for 720p; **480p figures below are derived by pixel ratio
(~0.45× of 720p) and are estimates — re-verify on the fal model page.**

| Tier / res | ~$/sec | **15s clip** | Wall-clock |
|---|---|---|---|
| **Fast 480p (default)** | ~$0.108 | **~$1.62** | <2 min |
| Standard 480p | ~$0.135 | ~$2.02 | ~1–3 min |
| Fast 720p | $0.2419 | ~$3.63 | <2 min |
| Standard 720p | $0.3034 | ~$4.55 | ~1–3 min |
| Standard 1080p | $0.682 | ~$10.23 | ~1–3 min |

Reference-to-video with **video** inputs gets a 0.6× multiplier.

**A 4-clip 9:16 reel of 15s clips at the 480p default: ~$6.5 (fast) to ~$8
(standard) in Seedance compute, generated in well under 10 minutes total.**

---

## Quick reference — full worked prompt (single shot)

> *The woman holds the umbrella steady as rain streaks past. Puddles ripple and
> neon reflections shimmer on the wet pavement. Slow dolly in toward her face.
> Moody cyberpunk lighting, teal and magenta, cinematic and filmic. Preserve the
> composition and colors of the input image. Avoid jitter, warping, and bent
> limbs.*

Subject · Action · Environment · Camera (one move) · Style (one lighting line) ·
Constraints. 58 words.

---

## Common failure modes

| Symptom | Fix |
|---|---|
| Jittery / warping motion | Add negatives; remove "fast"; slow the action adverbs. |
| Subject morphs / loses identity | Add "preserve the composition and colors of the input image"; shorten duration or split into shots. |
| Camera does nothing | State exactly one camera move; don't bury it mid-sentence. |
| Clip feels static for 15s | Use a multi-shot prompt (`Shot 1 / Cut to Shot 2`) to fill the duration. |
| Audio out of sync | Trim audio to ≤8s; explicitly say "sync … to the beat of @Audio1." |
| Cropped/letterboxed vertical | Set `aspect_ratio: 9:16` at generation — never crop in post. |
