#!/usr/bin/env python3
"""
generate_video.py — Seedance 2.0 image-to-video on fal.ai.

Turns a reference image (+ optional audio reference) and a Seedance-formatted
prompt into a rendered MP4. Auto-selects the correct fal endpoint:

  * image-to-video      -> single source image, no audio reference
  * reference-to-video  -> when an audio (or extra image/video) reference is given

Local file paths are uploaded to fal automatically; http(s) URLs and data-URIs
are passed through as-is.

Requires:
  pip install fal-client requests
  export FAL_KEY="..."

Examples:
  # Draft, vertical, fast tier, clean video (overlay music later in Remotion)
  python generate_video.py --image kf_01.png \\
      --prompt "Slow push-in as the man turns to camera. Cold dawn light. \\
                Preserve composition and colors. Avoid jitter." \\
      --aspect 9:16 --resolution 720p --duration 5 --tier fast --no-audio \\
      --out clips/clip_01.mp4

  # Final keeper, 1080p standard
  python generate_video.py --image kf_01.png --prompt "<locked prompt>" \\
      --aspect 9:16 --resolution 1080p --duration 5 --tier standard \\
      --out finals/clip_01.mp4

  # With audio reference -> routes to reference-to-video
  python generate_video.py --image kf_03.png --audio beat.mp3 \\
      --prompt "@Image1 reacts. Use @Audio1 as the rhythm; sync the cut to the beat." \\
      --aspect 9:16 --resolution 720p --duration 5 --tier fast \\
      --out clips/clip_03.mp4
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

try:
    import fal_client
except ImportError:
    sys.exit("Missing dependency: pip install fal-client")

try:
    import requests
except ImportError:
    sys.exit("Missing dependency: pip install requests")


def is_remote(ref: str) -> bool:
    """True for http(s) URLs and data-URIs (pass-through); False for local paths."""
    if ref.startswith("data:"):
        return True
    scheme = urlparse(ref).scheme
    return scheme in ("http", "https")


def to_url(ref: str) -> str:
    """Upload a local file to fal and return its URL; pass remote refs through."""
    if is_remote(ref):
        return ref
    p = Path(ref).expanduser()
    if not p.is_file():
        sys.exit(f"File not found: {ref}")
    print(f"  uploading {p.name} ...", flush=True)
    return fal_client.upload_file(str(p))


def build(args) -> tuple[str, dict]:
    """Return (endpoint, arguments) based on the inputs provided."""
    use_reference = bool(args.audio) or len(args.image) > 1 or bool(args.video)
    tier = "fast/" if args.tier == "fast" else ""

    common = {
        "prompt": args.prompt,
        "resolution": args.resolution,
        "duration": str(args.duration),
        "aspect_ratio": args.aspect,
        "generate_audio": not args.no_audio,
    }

    if use_reference:
        endpoint = f"bytedance/seedance-2.0/{tier}reference-to-video"
        arguments = {
            **common,
            "image_urls": [to_url(i) for i in args.image],
        }
        if args.video:
            arguments["video_urls"] = [to_url(v) for v in args.video]
        if args.audio:
            arguments["audio_urls"] = [to_url(a) for a in args.audio]
        # Guardrails from the model's limits
        total = len(arguments.get("image_urls", [])) \
            + len(arguments.get("video_urls", [])) \
            + len(arguments.get("audio_urls", []))
        if total > 12:
            sys.exit("Too many reference files: max 12 across all modalities.")
        if len(arguments.get("audio_urls", [])) > 3:
            sys.exit("Max 3 audio references.")
    else:
        endpoint = f"bytedance/seedance-2.0/{tier}image-to-video"
        arguments = {**common, "image_url": to_url(args.image[0])}
        if args.end_image:
            arguments["end_image_url"] = to_url(args.end_image)

    return endpoint, arguments


def on_update(update):
    if isinstance(update, fal_client.InProgress):
        for log in (update.logs or []):
            print("  " + log.get("message", ""), flush=True)


def download(url: str, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    print(f"  downloading -> {out}", flush=True)
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(out, "wb") as f:
            for chunk in r.iter_content(chunk_size=1 << 16):
                f.write(chunk)


def main() -> None:
    ap = argparse.ArgumentParser(description="Seedance 2.0 i2v on fal.ai")
    ap.add_argument("--image", action="append", required=True,
                    help="Source image (path or URL). Repeat for multi-image "
                         "references (auto-uses reference-to-video).")
    ap.add_argument("--prompt", required=True, help="Seedance 6-part prompt.")
    ap.add_argument("--audio", action="append", default=[],
                    help="Audio reference (path or URL). Forces reference-to-video. "
                         "MP3 preferred, <=15s combined.")
    ap.add_argument("--video", action="append", default=[],
                    help="Video reference (path or URL). Forces reference-to-video.")
    ap.add_argument("--end-image", dest="end_image", default=None,
                    help="End frame for start->end transition (image-to-video only).")
    ap.add_argument("--aspect", default="9:16",
                    help="9:16 (default), 16:9, 1:1, 4:3, 3:4, 21:9, auto")
    ap.add_argument("--resolution", default="480p",
                    choices=["480p", "720p", "1080p"],
                    help="480p (default, cheapest) / 720p / 1080p. "
                         "1080p is standard-tier only.")
    ap.add_argument("--duration", default="15",
                    help='Seconds 4-15, or "auto" (default 15).')
    ap.add_argument("--tier", default="fast", choices=["fast", "standard"],
                    help="fast = cheaper/quicker drafts; standard = final quality.")
    ap.add_argument("--no-audio", action="store_true",
                    help="Set generate_audio=false (clean video; same price). "
                         "Use for compilation reels where you overlay music later.")
    ap.add_argument("--out", required=True, help="Output .mp4 path.")
    args = ap.parse_args()

    if not os.environ.get("FAL_KEY"):
        sys.exit("Set FAL_KEY in your environment.")

    endpoint, arguments = build(args)
    print(f"Endpoint: {endpoint}")
    print(f"Args: { {k: v for k, v in arguments.items() if k != 'prompt'} }")

    result = fal_client.subscribe(
        endpoint, arguments=arguments, with_logs=True, on_queue_update=on_update,
    )

    video = (result or {}).get("video") or {}
    url = video.get("url")
    if not url:
        sys.exit(f"No video URL in response: {result}")

    print(f"Done. seed={result.get('seed')}  url={url}")
    download(url, Path(args.out))
    print(f"Saved: {args.out}")


if __name__ == "__main__":
    main()
