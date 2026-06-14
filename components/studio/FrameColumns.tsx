"use client";

import { Fragment, useState } from "react";
import { ImagePromptCard, type KeyframeStatus } from "@/components/studio/ImagePromptCard";
import { MediaCard, MediaCardStyles } from "@/components/ui/MediaCard";
import { useProjectPipeline } from "@/lib/studio/useProjectPipeline";
import { useStudioState } from "@/lib/studio/useStudioState";
import type { PipelineStatus } from "@/types/database";

/**
 * FrameColumns — the `N` keyframe columns at the bottom of the pipeline (right panel).
 *
 * Ported from the prototype's `FrameColumns` (`documents/design-handoff/cc-studio.jsx`) and
 * reconciled with the **N-keyframe model** (Rule 7 deviation in reference/design-language.md):
 * the prototype drew the old seam model (`N+1` columns, `F0…FN`, `F(i)→F(i+1)` clip tags); this
 * renders exactly **`clipCount` columns**, tags **`F1`…`FN`**, with **no seam tags/labels**.
 *
 * Each column (centered, gap 16) is:
 *   1. a mono **frame tag** (`F1`…, 11px/800, tracking .1em, `--accent-strong`);
 *   2. a **9:16 `MediaCard`** (Phase 1 primitive, MW ≈ 74 → MH 132) whose visual state reflects
 *      this keyframe's local status;
 *   3. an **{@link ImagePromptCard}** (drop-target references row + editable prompt + round Play).
 * Columns are separated by 1.5px **dashed** vertical dividers (margin `0 18px`).
 *
 * Changing the composer's clip-count dropdown updates `clipCount` in `useStudioState`, which
 * rebuilds this to exactly that many columns (DoD).
 *
 * **State ownership:** `clipCount` is read from the store; per-keyframe generation status is
 * **local** here (no store field — Phase 3 is mock-only), keyed by column index, and passed down
 * to each `ImagePromptCard` as `status` + `onTogglePlay` so the Play button and the MediaCard above
 * it stay in sync. Per-frame references are local **inside** each `ImagePromptCard`.
 *
 * `MediaCardStyles` is mounted here (once) because the Studio render tree's only use of `MediaCard`
 * is in these columns — `StudioLayout` does not mount the primitive's scoped `<style>`.
 *
 * @example
 *   <FrameColumns />
 */

/** 9:16 keyframe media height (px), lifted from the prototype's `MH`. */
const MEDIA_HEIGHT = 132;
/** 9:16 keyframe media width (px) = round(MH * 9 / 16), lifted from the prototype's `MW`. */
const MEDIA_WIDTH = Math.round((MEDIA_HEIGHT * 9) / 16);

/**
 * Seed prompts per keyframe — ported from the prototype's `PROMPT_POOL` (cc-studio.jsx). Index `i`
 * gets `PROMPT_POOL[i]`, clamped to the last entry when there are more columns than prompts.
 */
const PROMPT_POOL: string[] = [
  "Macro detail, shallow focus — golden light catching steam off a fresh cup.",
  "Hold the warm light, widen slightly — the barista's hand reaching for the portafilter.",
  "The motion resolves into the hero pour — milk lands, crema blooms, light flares.",
  "A tighter crop on the cup — foam art curling under steady, practiced hands.",
  "The pour settles; a slow pull-back, warmth spreading across the room.",
  "Patrons drift in — quiet conversation, the clink of cups, the day finding its rhythm.",
];

/** Seed prompt text for column `frameIndex` (clamped to the pool). */
function promptForFrame(frameIndex: number): string {
  return PROMPT_POOL[Math.min(frameIndex, PROMPT_POOL.length - 1)];
}

/**
 * Seed the initial local status for column `frameIndex` — mirrors the prototype's staged feel
 * (first frame ready, second rendering, the rest queued) so the columns aren't all blank on load.
 */
function seedStatusForFrame(frameIndex: number): KeyframeStatus {
  if (frameIndex === 0) return "done";
  if (frameIndex === 1) return "gen";
  return "blank";
}

/** Cycle a keyframe status one step: blank → gen → done → blank. */
function nextKeyframeStatus(current: KeyframeStatus): KeyframeStatus {
  if (current === "blank") return "gen";
  if (current === "gen") return "done";
  return "blank";
}

/**
 * Map a DB `frames.status` (`PipelineStatus`) to the column's visual `KeyframeStatus`.
 *
 * The pipeline lifecycle (`blank → queued → rendering → done → failed`) collapses onto the
 * card's three visual states: anything in flight (`queued`/`rendering`) shows the spinner
 * (`gen`); `done` shows the image; everything else (incl. `failed` at M1, no media yet) reads
 * `blank`. M2 wires a distinct failed treatment.
 */
function frameStatusToKeyframeStatus(status: PipelineStatus): KeyframeStatus {
  if (status === "done") return "done";
  if (status === "queued" || status === "rendering") return "gen";
  return "blank";
}

export default function FrameColumns(): React.JSX.Element {
  const clipCount = useStudioState((state) => state.clipCount);
  // Real scaffolded keyframe rows for the active project (Phase 4 SP4), live via Realtime.
  const { frames, hasActiveProject } = useProjectPipeline();

  // Reason: per-keyframe status is LOCAL placeholder state for the Play toggle (no real keyframe
  // generation until M2). Keyed by column index; when a real project is active the DB
  // `frames.status` seeds the visual state and live Realtime updates flow through it. Without a
  // local override the column reflects the persisted status; clicking Play cycles a local preview.
  const [statusByFrameIndex, setStatusByFrameIndex] = useState<Record<number, KeyframeStatus>>({});

  // Column count comes from the REAL frame rows once they exist; otherwise it falls back to the
  // store `clipCount` placeholder so `/studio` still renders for a brand-new session AND during the
  // brief window before a freshly-generated project's scaffold rows arrive over Realtime.
  const hasRealRows = hasActiveProject && frames.length > 0;
  const columnCount = hasRealRows ? frames.length : clipCount;

  // Persisted DB status per column (slot order) when real rows exist — drives the initial visual
  // state and live Realtime updates; the local toggle below can override it (placeholder Play).
  const dbStatusOfFrame = (frameIndex: number): KeyframeStatus | undefined => {
    const frameRow = frames[frameIndex];
    return frameRow ? frameStatusToKeyframeStatus(frameRow.status) : undefined;
  };

  const seedOrDbStatus = (frameIndex: number): KeyframeStatus =>
    hasRealRows ? (dbStatusOfFrame(frameIndex) ?? "blank") : seedStatusForFrame(frameIndex);

  const statusOfFrame = (frameIndex: number): KeyframeStatus =>
    statusByFrameIndex[frameIndex] ?? seedOrDbStatus(frameIndex);

  const toggleFrameStatus = (frameIndex: number): void => {
    setStatusByFrameIndex((current) => ({
      ...current,
      [frameIndex]: nextKeyframeStatus(current[frameIndex] ?? seedOrDbStatus(frameIndex)),
    }));
  };

  const frameIndexes = Array.from({ length: columnCount }, (_, index) => index);

  return (
    <div style={{ display: "flex", alignItems: "stretch", flex: 1, minHeight: 0 }}>
      <MediaCardStyles />
      {frameIndexes.map((frameIndex) => {
        const status = statusOfFrame(frameIndex);
        const frameTag = `F${frameIndex + 1}`;
        return (
          <Fragment key={frameIndex}>
            {frameIndex > 0 && (
              <div
                aria-hidden
                style={{
                  flex: "none",
                  width: 0,
                  alignSelf: "stretch",
                  margin: "0 18px",
                  borderLeft: "1.5px dashed var(--border-2)",
                }}
              />
            )}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 16,
              }}
            >
              {/* frame tag — F1…FN, no seam labels (N-keyframe model) */}
              <span
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: ".1em",
                  color: "var(--accent-strong)",
                }}
              >
                {frameTag}
              </span>

              {/* 9:16 keyframe image — centered on top */}
              <MediaCard status={status} width={MEDIA_WIDTH} />

              {/* image-prompt card — references drop target + prompt + Play */}
              <ImagePromptCard
                frameIndex={frameIndex}
                initialPrompt={promptForFrame(frameIndex)}
                status={status}
                onTogglePlay={() => toggleFrameStatus(frameIndex)}
              />
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
