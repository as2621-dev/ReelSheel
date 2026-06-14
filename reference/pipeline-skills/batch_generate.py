#!/usr/bin/env python3
"""
batch_generate.py — Nano Banana Pro (Gemini 3 Pro Image) batch image generation.

Reads a JSONL of prompts (one keyframe per line), submits them as a single
Gemini Batch API job (50% cheaper, async, 24h SLO), polls to completion, and
writes one PNG per request keyed by its `key` field.

Input JSONL — one object per line:
  {"key": "kf_01", "prompt": "<full Nano Banana Pro prompt>", "refs": ["face.png", "outfit.png"]}
  {"key": "kf_02", "prompt": "<...>"}                      # refs optional

Requires:
  pip install google-genai
  export GEMINI_API_KEY="..."

Usage:
  python batch_generate.py --prompts prompts.jsonl --aspect 9:16 --resolution 2K --out keyframes/

Notes:
  * Aspect ratio and resolution are appended to each prompt as plain text
    (always honored by the model) unless already present.
  * Reference images are inlined as base64 parts; keep total inline payload
    under ~20MB. For large reference sets, switch to the File API + JSONL `src`.
  * Result-walking targets the google-genai batch response shape; if your SDK
    version differs, adjust extract_images().
"""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import sys
import time
from pathlib import Path

try:
    from google import genai
except ImportError:
    sys.exit("Missing dependency: pip install google-genai")

MODEL = "gemini-3-pro-image-preview"  # Nano Banana Pro
DONE_STATES = {"JOB_STATE_SUCCEEDED", "JOB_STATE_FAILED", "JOB_STATE_CANCELLED",
               "JOB_STATE_EXPIRED"}


def load_prompts(path: Path) -> list[dict]:
    rows = []
    with open(path) as f:
        for ln, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as e:
                sys.exit(f"Bad JSON on line {ln}: {e}")
            if "key" not in obj or "prompt" not in obj:
                sys.exit(f"Line {ln} needs both 'key' and 'prompt'.")
            rows.append(obj)
    if not rows:
        sys.exit("No prompts found.")
    return rows


def decorate(prompt: str, aspect: str, resolution: str) -> str:
    tail = ""
    if aspect and aspect not in prompt:
        tail += f" {aspect} vertical format." if aspect == "9:16" else f" {aspect} format."
    if resolution and resolution.lower() not in prompt.lower():
        tail += f" {resolution} resolution."
    return prompt + tail


def image_part(path: str) -> dict:
    p = Path(path).expanduser()
    if not p.is_file():
        sys.exit(f"Reference image not found: {path}")
    mime = mimetypes.guess_type(str(p))[0] or "image/png"
    data = base64.b64encode(p.read_bytes()).decode("ascii")
    return {"inline_data": {"mime_type": mime, "data": data}}


def build_requests(rows: list[dict], aspect: str, resolution: str) -> list[dict]:
    reqs = []
    for r in rows:
        parts = [{"text": decorate(r["prompt"], aspect, resolution)}]
        for ref in r.get("refs", []) or []:
            parts.append(image_part(ref))
        reqs.append({
            "contents": [{"parts": parts}],
            "config": {"response_modalities": ["TEXT", "IMAGE"]},
        })
    return reqs


def extract_images(response) -> list[bytes]:
    """Pull image bytes from a single GenerateContentResponse-like object."""
    out = []
    candidates = getattr(response, "candidates", None) or []
    for cand in candidates:
        content = getattr(cand, "content", None)
        parts = getattr(content, "parts", None) or []
        for part in parts:
            inline = getattr(part, "inline_data", None)
            if inline is None and isinstance(part, dict):
                inline = part.get("inline_data") or part.get("inlineData")
            data = getattr(inline, "data", None) if inline is not None else None
            if data is None and isinstance(inline, dict):
                data = inline.get("data")
            if not data:
                continue
            raw = data if isinstance(data, (bytes, bytearray)) else None
            if raw is None:
                try:
                    raw = base64.b64decode(data)
                except Exception:
                    continue
            out.append(bytes(raw))
    return out


def collect_responses(job):
    """Return inline responses in submission order across SDK shapes."""
    dest = getattr(job, "dest", None)
    if dest is not None:
        inlined = getattr(dest, "inlined_responses", None)
        if inlined:
            return [getattr(ir, "response", ir) for ir in inlined]
    # Fallbacks for other SDK versions
    inlined = getattr(job, "inlined_responses", None)
    if inlined:
        return [getattr(ir, "response", ir) for ir in inlined]
    return []


def main() -> None:
    ap = argparse.ArgumentParser(description="Nano Banana Pro batch image gen")
    ap.add_argument("--prompts", required=True, help="Input JSONL path.")
    ap.add_argument("--out", required=True, help="Output directory for PNGs.")
    ap.add_argument("--aspect", default="9:16", help="Aspect ratio (default 9:16).")
    ap.add_argument("--resolution", default="2K", help="1K / 2K / 4K (default 2K).")
    ap.add_argument("--poll", type=int, default=30, help="Poll interval seconds.")
    ap.add_argument("--timeout", type=int, default=86400, help="Max wait seconds.")
    args = ap.parse_args()

    if not os.environ.get("GEMINI_API_KEY"):
        sys.exit("Set GEMINI_API_KEY in your environment.")

    rows = load_prompts(Path(args.prompts))
    keys = [r["key"] for r in rows]
    requests = build_requests(rows, args.aspect, args.resolution)

    client = genai.Client()
    print(f"Submitting batch of {len(requests)} request(s) to {MODEL} ...")
    job = client.batches.create(
        model=MODEL, src=requests,
        config={"display_name": f"image-prompt-{int(time.time())}"},
    )
    name = job.name
    print(f"Created batch job: {name}")

    waited = 0
    while getattr(job, "state", None) not in DONE_STATES:
        if waited >= args.timeout:
            sys.exit(f"Timed out after {waited}s. Job still: {job.state}")
        time.sleep(args.poll)
        waited += args.poll
        job = client.batches.get(name=name)
        print(f"  [{waited}s] state={job.state}")

    if job.state != "JOB_STATE_SUCCEEDED":
        sys.exit(f"Job ended in state {job.state}: {getattr(job, 'error', '')}")

    responses = collect_responses(job)
    if not responses:
        sys.exit("Job succeeded but no inline responses found — check SDK version "
                 "/ switch to File API output and adjust collect_responses().")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = 0
    for i, resp in enumerate(responses):
        key = keys[i] if i < len(keys) else f"img_{i+1:02d}"
        imgs = extract_images(resp)
        if not imgs:
            print(f"  ! {key}: no image returned")
            continue
        for j, raw in enumerate(imgs):
            suffix = "" if j == 0 else f"_v{j+1}"
            path = out_dir / f"{key}{suffix}.png"
            path.write_bytes(raw)
            print(f"  saved {path}")
            saved += 1

    print(f"Done. {saved} image(s) -> {out_dir}/")


if __name__ == "__main__":
    main()
