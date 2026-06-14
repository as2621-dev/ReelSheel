/**
 * Tests for `pipeline-math.ts` — encode WHY the 1:1:1 model matters (CLAUDE.md Rule 9).
 *
 * The product's core insight is that every reel slot maps a scene → keyframe → clip
 * exactly once, by index, with `clip[i].source_frame_index === i`. These tests pass for
 * correct output AND fail loudly if that mapping or slot identity is ever broken — so a
 * future refactor that mis-wires a clip to the wrong keyframe cannot ship green.
 *
 * Pure math only — no Supabase, no network (the data-access layer is tested via the live
 * smoke check, not here).
 */

import { describe, expect, it } from "vitest";
import {
  assertPipelineInvariants,
  batchKeyForSlot,
  buildClips,
  buildFrames,
  type ClipDescriptor,
} from "./pipeline-math";

describe("batchKeyForSlot", () => {
  it("zero-pads to the kf_0N form the schema's unique constraint expects", () => {
    // WHY: batch_key is the join key from Gemini Batch output back to a frame slot, and
    // (project_id, batch_key) is UNIQUE in SP1. A drift here breaks the scaffold insert.
    expect(batchKeyForSlot(1)).toBe("kf_01");
    expect(batchKeyForSlot(6)).toBe("kf_06");
  });
});

describe("buildFrames", () => {
  it("produces exactly clip_count frames indexed 1..N with kf_0N keys, all blank", () => {
    const frames = buildFrames(4);
    expect(frames).toHaveLength(4);
    expect(frames.map((frame) => frame.frameIndex)).toEqual([1, 2, 3, 4]);
    expect(frames.map((frame) => frame.batchKey)).toEqual(["kf_01", "kf_02", "kf_03", "kf_04"]);
    expect(frames.every((frame) => frame.status === "blank")).toBe(true);
  });

  it("rejects clip_count outside the 2..6 contract range (fail loud, Rule 12)", () => {
    expect(() => buildFrames(1)).toThrow(/clip_count/);
    expect(() => buildFrames(7)).toThrow(/clip_count/);
    expect(() => buildFrames(3.5)).toThrow(/clip_count/);
  });
});

describe("buildClips", () => {
  it("maps every clip to its own keyframe: source_frame_index === clip_index", () => {
    // WHY: this is the load-bearing 1:1 identity — each clip animates exactly one frame.
    const clips = buildClips(4, 60);
    expect(clips).toHaveLength(4);
    for (let slotIndex = 1; slotIndex <= 4; slotIndex++) {
      const clip = clips[slotIndex - 1];
      expect(clip.clipIndex).toBe(slotIndex);
      expect(clip.sourceFrameIndex).toBe(slotIndex);
    }
  });

  it("splits the reel length evenly per clip and defaults trim to the full clip", () => {
    const clips = buildClips(4, 60);
    expect(clips.every((clip) => clip.durationSeconds === 15)).toBe(true);
    expect(clips.every((clip) => clip.trimInSeconds === 0)).toBe(true);
    expect(clips.every((clip) => clip.trimOutSeconds === 15)).toBe(true);
    expect(clips.every((clip) => clip.endFrameIndex === null)).toBe(true);
  });

  it("rounds non-divisible durations deterministically (10s over 3 clips)", () => {
    const clips = buildClips(3, 10);
    expect(clips.every((clip) => clip.durationSeconds === 3.333)).toBe(true);
  });

  it("rejects a non-positive reel length (fail loud, Rule 12)", () => {
    expect(() => buildClips(4, 0)).toThrow(/reel_length_seconds/);
  });
});

describe("assertPipelineInvariants", () => {
  it("passes for a correctly built pipeline", () => {
    const clipCount = 4;
    const frames = buildFrames(clipCount);
    const clips = buildClips(clipCount, 60);
    expect(() => assertPipelineInvariants(frames, clips, clipCount)).not.toThrow();
  });

  it("throws when frames.length !== clip_count (1:1:1 broken)", () => {
    const clips = buildClips(4, 60);
    const tooFewFrames = buildFrames(4).slice(0, 3); // deliberately drop a frame
    expect(() => assertPipelineInvariants(tooFewFrames, clips, 4)).toThrow(/1:1:1/);
  });

  it("throws when clips.length !== clip_count (1:1:1 broken)", () => {
    const frames = buildFrames(4);
    const tooManyClips = [...buildClips(4, 60), buildClips(4, 60)[0]]; // deliberately duplicate
    expect(() => assertPipelineInvariants(frames, tooManyClips, 4)).toThrow(/1:1:1/);
  });

  it("throws when a clip points at the wrong keyframe (slot identity broken)", () => {
    // WHY: this is the regression that must never ship — clip[2] animating frame 1.
    // If someone refactors buildClips and breaks source_frame_index === clip_index,
    // this test fails. That is the whole point of the guard.
    const clipCount = 4;
    const frames = buildFrames(clipCount);
    const clips = buildClips(clipCount, 60);
    const broken: ClipDescriptor[] = clips.map((clip) =>
      clip.clipIndex === 2 ? { ...clip, sourceFrameIndex: 1 } : clip,
    );
    expect(() => assertPipelineInvariants(frames, broken, clipCount)).toThrow(/Slot-identity/);
  });

  it("throws when a frame's batch_key drifts from kf_0N", () => {
    const clipCount = 4;
    const frames = buildFrames(clipCount).map((frame) =>
      frame.frameIndex === 3 ? { ...frame, batchKey: "kf_99" } : frame,
    );
    const clips = buildClips(clipCount, 60);
    expect(() => assertPipelineInvariants(frames, clips, clipCount)).toThrow(/Slot-identity/);
  });
});
