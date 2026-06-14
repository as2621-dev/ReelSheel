"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chip, ChipStyles, type ChipStatus } from "@/components/ui/Chip";
import { Icon } from "@/lib/icons";
import { buildClips } from "@/lib/pipeline-math";
import { useProjectPipeline } from "@/lib/studio/useProjectPipeline";
import { useStudioState } from "@/lib/studio/useStudioState";

/**
 * VideoEditor — the simple reel editor card (Phase 3, Sub-phase 4).
 *
 * Ported faithfully from `documents/design-handoff/cc-studio.jsx`'s `VideoEditor`, reconciled
 * with the 4-keyframe model (Rule 7): clip tags show the **scene** (`S1`…`SN`), not the old
 * seam frame tag (`F0 → F1`). Zero props — pulls `clipCount` / `reelLen` straight from the
 * shared `useStudioState` store so changing the composer dropdowns live-rebuilds the clips and
 * recomputes per-clip durations (`reelSec / clipCount`, via `pipeline-math.buildClips`).
 *
 * Composition (reference/design-language.md "Reel editor"):
 *   - a ruler of mono timecodes (one per clip start + the edited total),
 *   - a track of `clipCount` clips laid end-to-end (sprocket fill, `C1`…`CN` label, scene tag
 *     `S1`…`SN`, status chip, duration), each with **two green trim handles** (drag in/out,
 *     ripple-stitch so clips stay contiguous) and a hatched "trimmed" tail for removed footage,
 *   - a draggable scrub playhead,
 *   - a 9:16 preview monitor with centered play/pause and the export icon beside `0:15 / 1:00`.
 *
 * Per-clip trim state (`trims[]`) and the demo status/selection/playhead are **local component
 * state** — there is no store field for trim in Phase 3 (Phase 4 wires real persistence).
 *
 * @example
 *   <VideoEditor />  // reads clipCount=4, reelLen="60s" → four 15s clips
 */

/** A single clip's local trim window, in seconds, relative to its own footage. */
interface ClipTrim {
  /** In-point offset from the clip start (0 ≤ trimIn < trimOut). */
  trimIn: number;
  /** Out-point offset from the clip start (trimIn < trimOut ≤ duration). */
  trimOut: number;
}

/** A resolved, laid-out clip segment ready to render on the track. */
interface ClipSegment {
  /** 1-based clip index (`clipIndex`). */
  clipIndex: number;
  /** Mono clip label (`C1`…`CN`). */
  clipLabel: string;
  /** Scene tag shown on the clip (`S1`…`SN`) — the 4-keyframe model, NOT a seam tag. */
  sceneTag: string;
  /** Demo pipeline status driving the status chip + tint (local mock for Phase 3). */
  clipStatus: ClipStatus;
  /** Untrimmed source duration of this clip in seconds (`reelSec / clipCount`). */
  sourceDurationSeconds: number;
  /** Current trimmed length in seconds (`trimOut - trimIn`). */
  trimmedLengthSeconds: number;
  /** Start time on the edited (ripple-stitched) timeline, in seconds. */
  startSeconds: number;
  /** Current trim window (local state). */
  trimIn: number;
  trimOut: number;
}

/** Demo statuses mirror the prototype's per-index seed (clip 1 done, clip 2 rendering, rest queued). */
type ClipStatus = "done" | "gen" | "queued";

/** A drag edge for a trim handle. */
type TrimEdge = "in" | "out";

/** Minimum kept footage per clip (seconds) — prevents collapsing a clip to zero width. */
const MIN_CLIP_SECONDS = 1;

/** Track sizing fallback before the ResizeObserver reports a real width. */
const DEFAULT_TRACK_WIDTH_PX = 820;

/** Map the demo `ClipStatus` to the Phase 1 `Chip` status (Rule 1 — reuse the primitive). */
const STATUS_TO_CHIP: Record<ClipStatus, ChipStatus> = {
  done: "ready",
  gen: "rendering",
  queued: "queued",
};

/**
 * Parse a `ReelLength` dropdown string (e.g. `"60s"`) into whole seconds.
 *
 * The store keeps the user-facing label (`"60s"`); the editor needs the numeric seconds for the
 * pipeline math. `parseInt` is safe here because every option is `<digits>s`.
 */
function reelLengthToSeconds(reelLen: string): number {
  return Number.parseInt(reelLen, 10);
}

/** Format seconds as `M:SS` (mono timecode), clamped at zero. */
function formatTimecode(totalSeconds: number): string {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = String(Math.floor(safeSeconds % 60)).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

/** Seed demo status for clip `i` (1-based): clip 1 ready, clip 2 rendering, the rest queued. */
function seedClipStatus(clipIndex: number): ClipStatus {
  if (clipIndex === 1) return "done";
  if (clipIndex === 2) return "gen";
  return "queued";
}

/** A small pause glyph (the shared Icon set ships `play` but not `pause`). */
function PauseGlyph(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width={20} aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

/** The minimal slot shape the editor lays out: a 1-based index + an untrimmed source duration. */
interface SourceClip {
  clipIndex: number;
  durationSeconds: number;
}

export default function VideoEditor(): React.JSX.Element {
  const clipCount = useStudioState((state) => state.clipCount);
  const reelLen = useStudioState((state) => state.reelLen);
  // Real scaffolded clip rows for the active project (Phase 4 SP4), live via Realtime.
  const { clips: liveClips, hasActiveProject } = useProjectPipeline();

  const reelSeconds = reelLengthToSeconds(reelLen);

  // Source clips come from the REAL scaffolded rows when a project is active (slot order, real
  // per-clip durations); otherwise fall back to pipeline-math.buildClips against the store
  // `clipCount`/`reelLen` placeholder so `/studio` renders for a brand-new session. Either way the
  // per-clip duration is the canonical `reelSec / clipCount` slot math (Rule 2/8 — never inlined).
  const sourceClips = useMemo<SourceClip[]>(() => {
    if (hasActiveProject && liveClips.length > 0) {
      return liveClips.map((clip) => ({ clipIndex: clip.clipIndex, durationSeconds: clip.durationSeconds }));
    }
    return buildClips(clipCount, reelSeconds).map((clip) => ({
      clipIndex: clip.clipIndex,
      durationSeconds: clip.durationSeconds,
    }));
  }, [hasActiveProject, liveClips, clipCount, reelSeconds]);

  // Local trim window per clip (no store field — Phase 3 keeps trim local; see file docstring).
  const [trims, setTrims] = useState<ClipTrim[]>(() =>
    sourceClips.map((clip) => ({ trimIn: 0, trimOut: clip.durationSeconds })),
  );
  const [selectedClipIndex, setSelectedClipIndex] = useState(1);
  const [playheadSeconds, setPlayheadSeconds] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackWidthPx, setTrackWidthPx] = useState(DEFAULT_TRACK_WIDTH_PX);

  // Rebuild trims (and reset the transport) whenever the reel configuration changes — this is
  // the live "clip-count / reel-length rebuilds clips + durations" behavior from the DoD.
  useEffect(() => {
    setTrims(sourceClips.map((clip) => ({ trimIn: 0, trimOut: clip.durationSeconds })));
    setSelectedClipIndex(1);
    setPlayheadSeconds(0);
    setIsPlaying(false);
  }, [sourceClips]);

  useEffect(() => {
    const trackElement = trackRef.current;
    if (!trackElement) return;
    const observer = new ResizeObserver(() => setTrackWidthPx(trackElement.clientWidth));
    observer.observe(trackElement);
    setTrackWidthPx(trackElement.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Guard the single render between a config change and the reset effect: if `trims` is stale
  // (wrong length), fall back to full-length windows so the layout never reads out of bounds.
  const safeTrims =
    trims.length === sourceClips.length
      ? trims
      : sourceClips.map((clip) => ({ trimIn: 0, trimOut: clip.durationSeconds }));

  const pixelsPerSecond = trackWidthPx / reelSeconds;

  // Lay the trimmed clips end-to-end (ripple-stitch): each clip starts where the previous ended.
  const segments: ClipSegment[] = useMemo(() => {
    let accumulatedStart = 0;
    return sourceClips.map((clip, listIndex) => {
      const trim = safeTrims[listIndex];
      const trimmedLength = trim.trimOut - trim.trimIn;
      const segment: ClipSegment = {
        clipIndex: clip.clipIndex,
        clipLabel: `C${clip.clipIndex}`,
        sceneTag: `S${clip.clipIndex}`,
        clipStatus: seedClipStatus(clip.clipIndex),
        sourceDurationSeconds: clip.durationSeconds,
        trimmedLengthSeconds: trimmedLength,
        startSeconds: accumulatedStart,
        trimIn: trim.trimIn,
        trimOut: trim.trimOut,
      };
      accumulatedStart += trimmedLength;
      return segment;
    });
  }, [sourceClips, safeTrims]);

  const editedTotalSeconds = segments.reduce((sum, segment) => sum + segment.trimmedLengthSeconds, 0);
  const usedWidthPx = editedTotalSeconds * pixelsPerSecond;
  const activeSegment =
    segments.find(
      (segment) =>
        playheadSeconds >= segment.startSeconds &&
        playheadSeconds < segment.startSeconds + segment.trimmedLengthSeconds,
    ) ?? segments[0];

  const secondsFromClientX = useCallback(
    (clientX: number): number => {
      const trackElement = trackRef.current;
      if (!trackElement) return 0;
      const rect = trackElement.getBoundingClientRect();
      return ((clientX - rect.left) / rect.width) * reelSeconds;
    },
    [reelSeconds],
  );

  const secondsFromDeltaX = useCallback(
    (deltaClientX: number): number => {
      const trackElement = trackRef.current;
      if (!trackElement) return 0;
      const rect = trackElement.getBoundingClientRect();
      return (deltaClientX / rect.width) * reelSeconds;
    },
    [reelSeconds],
  );

  /**
   * Begin dragging a clip's in/out trim handle. Mutates only that clip's local trim window;
   * the layout `useMemo` re-ripples the following clips so they stay contiguous (DoD: trimming
   * reduces total footage and ripples following clips).
   */
  const startTrimDrag = (listIndex: number, edge: TrimEdge) => (event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedClipIndex(sourceClips[listIndex].clipIndex);

    const startClientX = event.clientX;
    const originalTrim = safeTrims[listIndex];
    const sourceDuration = sourceClips[listIndex].durationSeconds;
    document.body.style.userSelect = "none";

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaSeconds = secondsFromDeltaX(moveEvent.clientX - startClientX);
      setTrims((currentTrims) =>
        currentTrims.map((trim, index) => {
          if (index !== listIndex) return trim;
          if (edge === "in") {
            const nextIn = Math.min(Math.max(0, originalTrim.trimIn + deltaSeconds), trim.trimOut - MIN_CLIP_SECONDS);
            return { ...trim, trimIn: nextIn };
          }
          const nextOut = Math.max(
            Math.min(sourceDuration, originalTrim.trimOut + deltaSeconds),
            trim.trimIn + MIN_CLIP_SECONDS,
          );
          return { ...trim, trimOut: nextOut };
        }),
      );
    };
    const handleUp = () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  /** Begin scrubbing the playhead (clamped to the edited footage). */
  const startScrub = (event: React.PointerEvent) => {
    event.preventDefault();
    const setFromClientX = (clientX: number) =>
      setPlayheadSeconds(Math.min(Math.max(0, secondsFromClientX(clientX)), editedTotalSeconds));
    setFromClientX(event.clientX);
    document.body.style.userSelect = "none";

    const handleMove = (moveEvent: PointerEvent) => setFromClientX(moveEvent.clientX);
    const handleUp = () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  const previewLabel =
    activeSegment.clipStatus === "done"
      ? "preview"
      : activeSegment.clipStatus === "gen"
        ? "rendering…"
        : "in queue";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        border: "1px solid var(--border)",
        borderRadius: 16,
        background: "var(--surface)",
        boxShadow: "var(--shadow)",
        overflow: "hidden",
      }}
    >
      <ChipStyles />

      {/* body: timeline (left) + preview monitor (right) */}
      <div style={{ display: "flex", gap: 16, padding: 16 }}>
        {/* ---- preview monitor · self-contained player ---- */}
        <div style={{ order: 2, flex: "none", display: "flex", flexDirection: "column", width: 190, gap: 8 }}>
          <div
            style={{
              height: 18,
              display: "flex",
              alignItems: "center",
              fontFamily: "var(--mono)",
              fontSize: 10.5,
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ fontWeight: 700, color: "var(--text)" }}>{formatTimecode(playheadSeconds)}</span>
            <span style={{ color: "var(--text-3)", marginLeft: 4 }}>/ {formatTimecode(editedTotalSeconds)}</span>
            <button
              type="button"
              title="Export reel"
              style={{
                marginLeft: "auto",
                width: 22,
                height: 18,
                borderRadius: 5,
                border: "none",
                background: "var(--accent)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                padding: 0,
              }}
            >
              <Icon.layers width={12} />
            </button>
          </div>
          <div
            style={{
              position: "relative",
              borderRadius: 12,
              overflow: "hidden",
              border: "1px solid var(--border-2)",
              background: "#1f2921",
              aspectRatio: "9 / 16",
            }}
          >
            <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
              <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, letterSpacing: ".03em", color: "#fff", opacity: 0.9 }}>
                {previewLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsPlaying((playing) => !playing)}
              title="Play / pause"
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%,-50%)",
                width: 50,
                height: 50,
                borderRadius: "50%",
                border: "none",
                background: "rgba(255,255,255,.92)",
                color: "var(--text)",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                boxShadow: "0 4px 16px -4px rgba(0,0,0,.55)",
              }}
            >
              {isPlaying ? <PauseGlyph /> : <Icon.play width={20} style={{ marginLeft: 2 }} />}
            </button>
          </div>
        </div>

        {/* ---- timeline ---- */}
        <div style={{ order: 1, flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {/* ruler */}
          <div style={{ position: "relative", height: 18 }}>
            {segments.map((segment) => (
              <span
                key={`ruler-${segment.clipIndex}`}
                style={{
                  position: "absolute",
                  left: segment.startSeconds * pixelsPerSecond,
                  top: 0,
                  fontFamily: "var(--mono)",
                  fontSize: 8.5,
                  color: "var(--text-3)",
                }}
              >
                {formatTimecode(segment.startSeconds)}
              </span>
            ))}
            <span
              style={{
                position: "absolute",
                left: usedWidthPx,
                top: 0,
                transform: "translateX(-100%)",
                fontFamily: "var(--mono)",
                fontSize: 8.5,
                color: "var(--text-3)",
              }}
            >
              {formatTimecode(editedTotalSeconds)}
            </span>
          </div>

          {/* track */}
          <div
            ref={trackRef}
            onPointerDown={startScrub}
            style={{
              position: "relative",
              flex: 1,
              minHeight: 150,
              borderRadius: 10,
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              overflow: "hidden",
              cursor: "text",
            }}
          >
            {usedWidthPx < trackWidthPx - 1 && (
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: usedWidthPx,
                  right: 0,
                  background: "repeating-linear-gradient(45deg, transparent 0 7px, rgba(31,41,33,.035) 7px 14px)",
                  borderLeft: "1px dashed var(--border-2)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <span style={{ fontFamily: "var(--mono)", fontSize: 8.5, color: "var(--text-3)" }}>trimmed</span>
              </div>
            )}

            {segments.map((segment, listIndex) => {
              const isSelected = segment.clipIndex === selectedClipIndex;
              const tint =
                segment.clipStatus === "done"
                  ? "var(--accent-soft)"
                  : segment.clipStatus === "gen"
                    ? "color-mix(in oklab, var(--accent-soft) 55%, #fff)"
                    : "var(--surface-3)";
              const segmentLeftPx = segment.startSeconds * pixelsPerSecond;
              const segmentWidthPx = segment.trimmedLengthSeconds * pixelsPerSecond;
              const sprocketCount = Math.max(1, Math.round(segmentWidthPx / 26));
              return (
                <div
                  key={segment.clipIndex}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    setSelectedClipIndex(segment.clipIndex);
                  }}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: segmentLeftPx,
                    width: segmentWidthPx,
                    background: tint,
                    borderRight: "2px solid var(--surface-2)",
                    boxShadow: isSelected ? "inset 0 0 0 2px var(--accent)" : "inset 0 0 0 1px var(--border-2)",
                    borderRadius: isSelected ? 8 : 0,
                    overflow: "hidden",
                    cursor: "pointer",
                  }}
                >
                  {/* sprocket fill */}
                  <div style={{ position: "absolute", inset: 0, display: "flex", opacity: 0.5 }}>
                    {Array.from({ length: sprocketCount }).map((_, sprocketIndex) => (
                      <div
                        key={`sprocket-${segment.clipIndex}-${sprocketIndex}`}
                        style={{
                          width: 26,
                          flex: "none",
                          borderRight: "1px solid rgba(31,41,33,.06)",
                          background: "repeating-linear-gradient(45deg, var(--surface) 0 5px, var(--surface-2) 5px 10px)",
                        }}
                      />
                    ))}
                  </div>
                  {segment.clipStatus === "gen" && (
                    <span
                      style={{
                        position: "absolute",
                        inset: 0,
                        background: "linear-gradient(90deg,transparent,color-mix(in oklab,var(--accent) 16%,transparent),transparent)",
                      }}
                    />
                  )}
                  <div
                    style={{
                      position: "absolute",
                      top: 6,
                      left: 8,
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      pointerEvents: "none",
                    }}
                  >
                    <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, fontWeight: 800, color: "var(--text)" }}>
                      {segment.clipLabel}
                    </span>
                    {segmentWidthPx > 64 && (
                      <span style={{ fontFamily: "var(--mono)", fontSize: 8, color: "var(--text-3)" }}>
                        {segment.sceneTag}
                      </span>
                    )}
                  </div>
                  <span style={{ position: "absolute", bottom: 6, left: 8, pointerEvents: "none" }}>
                    <Chip status={STATUS_TO_CHIP[segment.clipStatus]} />
                  </span>
                  {segmentWidthPx > 78 && (
                    <span
                      style={{
                        position: "absolute",
                        bottom: 7,
                        right: 10,
                        fontFamily: "var(--mono)",
                        fontSize: 8.5,
                        color: "var(--text-2)",
                        pointerEvents: "none",
                      }}
                    >
                      {segment.trimmedLengthSeconds.toFixed(1)}s
                    </span>
                  )}

                  {/* TRIM HANDLES (two green handles per clip) */}
                  <div
                    onPointerDown={startTrimDrag(listIndex, "in")}
                    title={`In point · ${segment.trimIn.toFixed(1)}s`}
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: 13,
                      cursor: "ew-resize",
                      background: isSelected ? "var(--accent)" : "color-mix(in oklab, var(--accent) 55%, var(--surface))",
                      display: "grid",
                      placeItems: "center",
                      zIndex: 3,
                    }}
                  >
                    <span
                      style={{
                        width: 2,
                        height: 22,
                        borderRadius: 2,
                        background: "rgba(255,255,255,.85)",
                        boxShadow: "3px 0 0 rgba(255,255,255,.55), -3px 0 0 rgba(255,255,255,.55)",
                      }}
                    />
                  </div>
                  <div
                    onPointerDown={startTrimDrag(listIndex, "out")}
                    title={`Out point · ${segment.trimOut.toFixed(1)}s`}
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      right: 0,
                      width: 13,
                      cursor: "ew-resize",
                      background: isSelected ? "var(--accent)" : "color-mix(in oklab, var(--accent) 55%, var(--surface))",
                      display: "grid",
                      placeItems: "center",
                      zIndex: 3,
                    }}
                  >
                    <span
                      style={{
                        width: 2,
                        height: 22,
                        borderRadius: 2,
                        background: "rgba(255,255,255,.85)",
                        boxShadow: "3px 0 0 rgba(255,255,255,.55), -3px 0 0 rgba(255,255,255,.55)",
                      }}
                    />
                  </div>
                </div>
              );
            })}

            {/* playhead */}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: Math.min(playheadSeconds, editedTotalSeconds) * pixelsPerSecond,
                width: 0,
                zIndex: 5,
                pointerEvents: "none",
              }}
            >
              <div style={{ position: "absolute", top: -1, bottom: -1, left: -1, width: 2, background: "var(--text)" }} />
              <div style={{ position: "absolute", top: -7, left: -6, width: 12, height: 10, borderRadius: 3, background: "var(--text)" }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
