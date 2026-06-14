/**
 * Pipeline math — pure, deterministic slot arithmetic for the 4-keyframe / 1:1:1 model.
 *
 * The reel is `clip_count` slots wide. Each slot `i` (1..N) owns exactly one scene,
 * one keyframe (frame), and one clip, mapped 1:1:1 by index. The slot index is the
 * single source of order: `kf_0i` (frame batch_key) → `clip_0i` (clip) → position `i`.
 *
 * Everything here is plain TS (CLAUDE.md Rule 5 — deterministic logic is code, not the
 * model) and unit-tested in `pipeline-math.test.ts`. Never inline this arithmetic at
 * call sites (reference/conventions.md); import these helpers.
 *
 * See `reference/api-contracts.md` → "Invariants".
 */

import type { PipelineStatus } from "@/types/database";

/** Descriptor for one keyframe slot, ready to insert into `frames`. */
export interface FrameDescriptor {
  frameIndex: number;
  batchKey: string;
  status: PipelineStatus;
}

/** Descriptor for one clip slot, ready to insert into `clips`. */
export interface ClipDescriptor {
  clipIndex: number;
  sourceFrameIndex: number;
  endFrameIndex: number | null;
  durationSeconds: number;
  trimInSeconds: number;
  trimOutSeconds: number;
  status: PipelineStatus;
}

/** Slot count must be a whole number in the contract's 2..6 range. */
const MIN_CLIP_COUNT = 2;
const MAX_CLIP_COUNT = 6;

/**
 * Build the deterministic `batch_key` for a slot index, e.g. `1` → `"kf_01"`.
 *
 * Zero-padded to two digits to match the SQL schema's `(project_id, batch_key)` unique
 * key (SP1 used `kf_01` style). Slot indices are capped at 6 so two digits always suffice.
 *
 * @param slotIndex 1-based slot index (1..clip_count).
 * @returns The `kf_0N` slot key.
 *
 * @example
 *   batchKeyForSlot(1); // "kf_01"
 *   batchKeyForSlot(4); // "kf_04"
 */
export function batchKeyForSlot(slotIndex: number): string {
  return `kf_${String(slotIndex).padStart(2, "0")}`;
}

/**
 * Validate that `clipCount` is a whole number inside the contract's 2..6 range.
 *
 * Throws loudly (Rule 12) rather than silently producing a malformed pipeline.
 *
 * @param clipCount The requested number of slots.
 * @throws If `clipCount` is non-integer or outside 2..6.
 */
function assertValidClipCount(clipCount: number): void {
  if (!Number.isInteger(clipCount) || clipCount < MIN_CLIP_COUNT || clipCount > MAX_CLIP_COUNT) {
    throw new Error(
      `Invalid clip_count ${clipCount}: must be an integer in ${MIN_CLIP_COUNT}..${MAX_CLIP_COUNT} (reference/api-contracts.md). Fix the caller's clip_count.`,
    );
  }
}

/**
 * Round a number of seconds to milliseconds precision.
 *
 * `reel / clipCount` is rarely exact (e.g. 60/4 = 15, but 60/6 = 10, 10/3 = 3.333…).
 * We keep 3 decimal places so summed durations stay within the reel length without
 * compounding float noise, and the value is stable across runs (deterministic).
 */
function roundSeconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Build `clipCount` frame descriptors for a fresh project.
 *
 * Each frame `i` (1..N) gets `frame_index = i`, `batch_key = kf_0i`, status `blank`.
 *
 * @param clipCount Number of slots (2..6).
 * @returns One descriptor per slot, in slot order.
 *
 * @example
 *   buildFrames(2);
 *   // [{ frameIndex: 1, batchKey: "kf_01", status: "blank" },
 *   //  { frameIndex: 2, batchKey: "kf_02", status: "blank" }]
 */
export function buildFrames(clipCount: number): FrameDescriptor[] {
  assertValidClipCount(clipCount);
  const frames: FrameDescriptor[] = [];
  for (let slotIndex = 1; slotIndex <= clipCount; slotIndex++) {
    frames.push({
      frameIndex: slotIndex,
      batchKey: batchKeyForSlot(slotIndex),
      status: "blank",
    });
  }
  return frames;
}

/**
 * Build `clipCount` clip descriptors for a fresh project.
 *
 * Each clip `i` (1..N) gets `clip_index = i`, `source_frame_index = i` (it animates its
 * own keyframe), `end_frame_index = null` (no transition by default), and a per-clip
 * duration of `reelLengthSeconds / clipCount`. Trim defaults to the full clip
 * (`trim_in = 0`, `trim_out = duration`). Status starts `blank`.
 *
 * @param clipCount Number of slots (2..6).
 * @param reelLengthSeconds Total reel length in seconds (10..60).
 * @returns One descriptor per slot, in slot order.
 *
 * @example
 *   buildClips(4, 60);
 *   // each clip: durationSeconds 15, sourceFrameIndex === clipIndex, trimOut 15
 */
export function buildClips(clipCount: number, reelLengthSeconds: number): ClipDescriptor[] {
  assertValidClipCount(clipCount);
  if (!Number.isFinite(reelLengthSeconds) || reelLengthSeconds <= 0) {
    throw new Error(
      `Invalid reel_length_seconds ${reelLengthSeconds}: must be a positive number (reference/api-contracts.md, 10..60). Fix the caller's reel length.`,
    );
  }

  const perClipDuration = roundSeconds(reelLengthSeconds / clipCount);
  const clips: ClipDescriptor[] = [];
  for (let slotIndex = 1; slotIndex <= clipCount; slotIndex++) {
    clips.push({
      clipIndex: slotIndex,
      sourceFrameIndex: slotIndex,
      endFrameIndex: null,
      durationSeconds: perClipDuration,
      trimInSeconds: 0,
      trimOutSeconds: perClipDuration,
      status: "blank",
    });
  }
  return clips;
}

/**
 * Assert the 1:1:1 mapping and per-slot identity hold for a built pipeline.
 *
 * This is the guard the contract's invariants demand (reference/api-contracts.md):
 *   - `frames.length === clipCount` and `clips.length === clipCount`
 *   - `frames[i-1].frameIndex === i` and `frames[i-1].batchKey === kf_0i`
 *   - `clips[i-1].clipIndex === i` and `clips[i-1].sourceFrameIndex === i`
 *
 * Throws loudly (Rule 12) on any violation so a broken scaffold fails fast rather than
 * silently mis-mapping a clip to the wrong keyframe.
 *
 * @param frames Frame descriptors (slot order).
 * @param clips Clip descriptors (slot order).
 * @param clipCount Expected slot count.
 * @throws If any 1:1:1 or slot-identity invariant is violated.
 */
export function assertPipelineInvariants(
  frames: readonly FrameDescriptor[],
  clips: readonly ClipDescriptor[],
  clipCount: number,
): void {
  if (frames.length !== clipCount) {
    throw new Error(
      `1:1:1 violation: frames.length ${frames.length} !== clip_count ${clipCount}. Rebuild frames with buildFrames(clip_count).`,
    );
  }
  if (clips.length !== clipCount) {
    throw new Error(
      `1:1:1 violation: clips.length ${clips.length} !== clip_count ${clipCount}. Rebuild clips with buildClips(clip_count, reel_length_seconds).`,
    );
  }

  for (let slotIndex = 1; slotIndex <= clipCount; slotIndex++) {
    const frame = frames[slotIndex - 1];
    const clip = clips[slotIndex - 1];

    if (frame.frameIndex !== slotIndex) {
      throw new Error(
        `Slot-identity violation: frames[${slotIndex - 1}].frameIndex ${frame.frameIndex} !== ${slotIndex}.`,
      );
    }
    if (frame.batchKey !== batchKeyForSlot(slotIndex)) {
      throw new Error(
        `Slot-identity violation: frames[${slotIndex - 1}].batchKey "${frame.batchKey}" !== ` +
          `"${batchKeyForSlot(slotIndex)}".`,
      );
    }
    if (clip.clipIndex !== slotIndex) {
      throw new Error(
        `Slot-identity violation: clips[${slotIndex - 1}].clipIndex ${clip.clipIndex} !== ${slotIndex}.`,
      );
    }
    if (clip.sourceFrameIndex !== slotIndex) {
      throw new Error(
        `Slot-identity violation: clips[${slotIndex - 1}].sourceFrameIndex ${clip.sourceFrameIndex} !== ` +
          `${slotIndex} (each clip must animate its own keyframe).`,
      );
    }
  }
}
