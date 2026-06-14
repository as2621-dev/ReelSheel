---
name: image-prompt
description: >-
  Write highly optimized Nano Banana Pro (Gemini 3 Pro Image) prompts from a
  rough scene idea plus reference images, then batch-generate the images via the
  Google Gemini Batch API (50% cheaper, async). Use when the user gives a loose
  description of an image or a set of keyframes they want — e.g. "make a prompt
  for this scene", "turn this idea + these refs into a Nano Banana prompt",
  "generate the keyframes for the reel". Handles reference-image role assignment
  (face / pose / style / product), the Google prompt formula, and batch
  submission/polling/retrieval. Defaults: 9:16 vertical, 2K resolution.
---

# image-prompt — Nano Banana Pro Prompt Writer + Batch Generator

Two jobs:

1. **Write the prompt** — turn a rough idea + reference images into a precise,
   Nano Banana Pro–optimized prompt using Google's official formula.
2. **Generate** — submit prompts through the **Gemini Batch API** (`gemini-3-pro-image-preview`),
   poll, and save the returned images.

> Pipeline position: this is **Stage 1**. Its output keyframes feed the Seedance
> `seedance-2.0` skill (Stage 2). **Locked defaults: 9:16 · 2K.** Every keyframe
> is generated vertical so it animates and stitches without cropping.

---

## When to use

- The user has a **scene idea** (rough is fine) and wants an image.
- They have **reference images** to anchor identity, style, product, or layout
  (optional but the model uses up to 14).
- They want **several images at once** (a set of reel keyframes) — batch is ideal.

For a one-off interactive image where 24h async is too slow, skip batch and call
the standard `generateContent` endpoint with the same prompt (full price).

---

## Step 1 — Write the prompt (Google's formula)

Nano Banana Pro is a **reasoning** image model — it reads intent, physics, and
composition. Write **full descriptive sentences**, not comma-separated tags.
Lead with what matters most.

```
Subject  →  Composition/Framing  →  Action  →  Setting  →  Style  →  Lighting/Camera  →  Constraints
```

| Part | What goes here |
|---|---|
| **Subject** | The main person/object and key identifying details (defer to refs for identity). |
| **Composition** | Shot type + framing for **9:16 vertical**: "full-body vertical composition", "centered, head-to-knee", "subject lower third, headroom above". |
| **Action** | What the subject is doing; pose, expression, gesture. |
| **Setting** | Environment, background, depth. Keep it readable for a later animation pass. |
| **Style** | Photoreal / 3D / illustration; mood; era; render quality. |
| **Lighting/Camera** | One clear lighting setup + lens feel ("soft key from left, shallow depth, 50mm look"). |
| **Constraints** | What to avoid; exact on-image text in "quotes" (Nano Banana Pro renders text precisely). |

### Reference images — assign explicit roles

Nano Banana Pro accepts **up to 14 reference images** and holds identity for **up
to 5 people** in one scene. It does NOT guess what each reference is for — tell it:

> "Use **Image 1** for the man's facial identity. Use **Image 2** for the body
> pose. Use **Image 3** for the lighting and color grade. Use **Image 4** for the
> product on the table. Keep the face from Image 1 exact."

Role patterns that work well: `face / identity`, `pose / body`, `style / grade`,
`product / object`, `background / layout`, `composition reference`.

### Nano Banana Pro behaviors to exploit

- **Vertical by instruction:** state "**9:16 vertical format**" in the prompt; the
  batch request can also carry an aspect-ratio image config. Stating it in the
  prompt always works.
- **Resolution:** ask for "**2K resolution**" (pipeline default). 1K for fast
  drafts, 4K only when you truly need print detail (2× the price).
- **Text:** put exact strings in quotation marks — it renders them cleanly.
- **Edit, don't re-roll:** to revise, send the prior image back with a change
  instruction ("keep everything, change lighting to golden hour") instead of
  regenerating from scratch.
- **SynthID watermark** is always present on output — expected, non-removable.

### Worked prompt (9:16 keyframe)

> *A full-body vertical 9:16 shot of a 30-year-old athletic man standing
> straight-on, centered with headroom above, mid-stride as if about to walk
> toward camera. Use Image 1 for his exact facial identity and Image 2 for the
> outfit. Light-grey seamless studio background (#F4F6F8). Soft, even key light
> from front-left, gentle falloff, shallow depth of field, 50mm look. Crisp
> editorial product-photography style, 2K resolution, photorealistic. Avoid
> harsh shadows, distortion, and extra limbs.*

---

## Step 2 — Generate via the Gemini Batch API

Batch mode = **50% off** and results within a **24-hour SLO** (usually much
faster). Nano Banana / Gemini 3 Pro Image **is** batch-compatible (Imagen/Veo are
not). Two input modes: **inline** (small, <20 MB) or a **JSONL file**
(recommended for image sets and when references are attached).

Flow:

1. Build one request per keyframe. Each request **must** set
   `response_modalities: ["TEXT", "IMAGE"]`.
2. Attach reference images (upload via the File API, reference by URI; or inline
   small images as base64 parts).
3. Create the batch job on `gemini-3-pro-image-preview`.
4. Poll until the job state is succeeded.
5. Walk the responses, decode the inline image bytes, write PNGs — keyed back to
   each keyframe slot for Stage 2.

Use the bundled script (`scripts/batch_generate.py`):

```bash
export GEMINI_API_KEY="..."

# prompts.jsonl: one JSON object per line -> {"key": "kf_01", "prompt": "<full prompt>", "refs": ["face.png","outfit.png"]}
python scripts/batch_generate.py \
  --prompts prompts.jsonl \
  --aspect 9:16 --resolution 2K \
  --out keyframes/
# -> keyframes/kf_01.png, keyframes/kf_02.png, ...
```

The script keys each output by the request `key`, so the Stage-2 manifest can map
`kf_01.png → clip_01` deterministically.

---

## Parameters, cost & time

| Setting | Pipeline default | Notes |
|---|---|---|
| Model | `gemini-3-pro-image-preview` | Nano Banana Pro. |
| `response_modalities` | `["TEXT","IMAGE"]` | Required for image output. |
| Aspect ratio | `9:16` | Stated in prompt (+ optional config). |
| Resolution | `2K` | 1K draft / 4K only for print. |

| Resolution | Standard / image | **Batch / image (−50%)** |
|---|---|---|
| 1K–2K | $0.134 | **$0.067** |
| 4K | $0.24 | **$0.12** |

*(Google AI official pricing; re-verify before large runs.)*

**4 keyframes at 2K batch ≈ $0.27.** Per-image generation is ~10–20s once the
job runs; batch turnaround is async (minutes-to-hours, 24h SLO).

---

## Common failure modes

| Symptom | Fix |
|---|---|
| Wrong person / identity drift | Explicitly bind "Image N for facial identity, keep exact"; fewer competing face refs. |
| Image came out landscape/square | State "9:16 vertical format" in the prompt; set aspect config. |
| Reference ignored | Name its role explicitly ("Use Image 2 for the pose"). |
| Text garbled | Put the exact text in "quotes"; keep it short. |
| Batch request rejected | Ensure `response_modalities` includes `IMAGE`; keep inline payload <20 MB or switch to JSONL + File API. |
| Too expensive at scale | Draft at 1K, finalize keepers at 2K; stay on batch (never 4K unless needed). |
