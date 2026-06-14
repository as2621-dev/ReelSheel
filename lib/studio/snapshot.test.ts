/**
 * Tests for `snapshot.ts` — encode WHY the snapshot must be a *faithful, pure projection of
 * the screen* (CLAUDE.md Rule 9), not just a shape check.
 *
 * The phase Design invariant is that the chat sees the screen by receiving the same state the
 * right panel renders from. So these tests fail loudly if the snapshot ever desyncs from that
 * state: a slot count that doesn't equal `clipCount`, a selected index that doesn't match the
 * input, a `failed` status that gets dropped, free-text that isn't capped, or an empty project
 * that throws instead of yielding zero slots. They also assert the Zod boundary validator
 * rejects an invalid `PipelineStatus` (a snapshot is client-supplied and must be validated).
 *
 * Pure projection only — no Supabase, no network (the hooks that feed this are tested in SP3).
 */

import { describe, expect, it } from "vitest";
import { studioSnapshotSchema } from "@/lib/ai/schemas";
import type { Clip } from "@/lib/data/clips";
import type { Frame } from "@/lib/data/frames";
import type { Scene } from "@/lib/data/scenes";
import {
  SNAPSHOT_TEXT_CAP,
  type StudioSelection,
  type StudioSnapshotInput,
  buildStudioSnapshot,
} from "./snapshot";

/** Build a `Scene` fixture for a slot; overrides patch the AI-authored fields. */
function makeScene(sceneIndex: number, overrides: Partial<Scene> = {}): Scene {
  return {
    sceneId: `scene-${sceneIndex}`,
    projectId: "proj-1",
    sceneIndex,
    sceneTitle: `Scene ${sceneIndex}`,
    sceneDescription: `Description for scene ${sceneIndex}`,
    sceneSpanLabel: `${(sceneIndex - 1) * 15}–${sceneIndex * 15}s`,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Build a `Frame` fixture for a slot; overrides patch status / image / prompt. */
function makeFrame(frameIndex: number, overrides: Partial<Frame> = {}): Frame {
  return {
    frameId: `frame-${frameIndex}`,
    projectId: "proj-1",
    frameIndex,
    batchKey: `kf_0${frameIndex}`,
    imagePrompt: `Prompt for frame ${frameIndex}`,
    referenceIds: [],
    status: "blank",
    imagePath: null,
    errorMessage: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Build a `Clip` fixture for a slot; overrides patch status / duration. */
function makeClip(clipIndex: number, overrides: Partial<Clip> = {}): Clip {
  return {
    clipId: `clip-${clipIndex}`,
    projectId: "proj-1",
    clipIndex,
    sourceFrameIndex: clipIndex,
    endFrameIndex: null,
    videoPrompt: "",
    motion: "",
    durationSeconds: 15,
    trimInSeconds: 0,
    trimOutSeconds: 15,
    audioRef: null,
    keeper: false,
    attempts: 0,
    status: "blank",
    videoPath: null,
    falRequestId: null,
    errorMessage: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const NO_SELECTION: StudioSelection = {
  activePanel: null,
  selectedSceneIndex: null,
  selectedFrameIndex: null,
  selectedClipIndex: null,
};

/** A fully populated 4-slot project input (the common "mid-project" case). */
function makePopulatedInput(overrides: Partial<StudioSnapshotInput> = {}): StudioSnapshotInput {
  const clipCount = overrides.clipCount ?? 4;
  return {
    activeProjectId: "proj-1",
    reelSec: 60,
    clipCount,
    selection: NO_SELECTION,
    scenes: Array.from({ length: clipCount }, (_unused, offset) => makeScene(offset + 1)),
    frames: Array.from({ length: clipCount }, (_unused, offset) => makeFrame(offset + 1)),
    clips: Array.from({ length: clipCount }, (_unused, offset) => makeClip(offset + 1)),
    ...overrides,
  };
}

describe("buildStudioSnapshot — faithfulness to the screen", () => {
  it("emits exactly clipCount slots for a populated project (1:1:1 slot model)", () => {
    // WHY: the right panel renders one column per slot; a snapshot with a different slot
    // count would tell the chat about a screen the user isn't looking at.
    const snapshot = buildStudioSnapshot(makePopulatedInput({ clipCount: 4 }));
    expect(snapshot.slots).toHaveLength(4);
    expect(snapshot.slots.map((slot) => slot.slotIndex)).toEqual([1, 2, 3, 4]);
  });

  it("joins scene/frame/clip by index regardless of input array order", () => {
    // WHY: the hooks deliver rows sorted, but the join must be index-keyed, not positional —
    // a positional join would mis-wire a clip to the wrong keyframe (the 1:1:1 invariant).
    const input = makePopulatedInput({
      clipCount: 3,
      scenes: [makeScene(3, { sceneTitle: "Third" }), makeScene(1, { sceneTitle: "First" }), makeScene(2)],
      frames: [makeFrame(2, { status: "done" }), makeFrame(1), makeFrame(3)],
      clips: [makeClip(1), makeClip(3, { durationSeconds: 20 }), makeClip(2)],
    });
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots[0].sceneTitle).toBe("First");
    expect(snapshot.slots[2].sceneTitle).toBe("Third");
    expect(snapshot.slots[1].frameStatus).toBe("done");
    expect(snapshot.slots[2].clipDurationSec).toBe(20);
  });

  it("carries the reel config and the exact input selection through unchanged", () => {
    // WHY: "the scene I'm looking at" only works if the selected indices in the snapshot are
    // the ones the user actually selected — a desync here makes the chat answer about the
    // wrong slot.
    const selection: StudioSelection = {
      activePanel: "frames",
      selectedSceneIndex: 2,
      selectedFrameIndex: 2,
      selectedClipIndex: null,
    };
    const snapshot = buildStudioSnapshot(makePopulatedInput({ reelSec: 45, clipCount: 5, selection }));
    expect(snapshot.reelSec).toBe(45);
    expect(snapshot.clipCount).toBe(5);
    expect(snapshot.selection).toEqual(selection);
  });

  it("reflects a failed frame status in the right slot (status must survive serialization)", () => {
    // WHY: a downstream goal is the chat noticing "frame 3 failed". If a failed status were
    // dropped or defaulted, the chat would never see the failure (Rule 12 — fail loud).
    const input = makePopulatedInput({ clipCount: 4 });
    const framesWithFailure = input.frames.map((frame) =>
      frame.frameIndex === 3 ? { ...frame, status: "failed" as const } : frame,
    );
    const snapshot = buildStudioSnapshot({ ...input, frames: framesWithFailure });
    expect(snapshot.slots[2].frameStatus).toBe("failed");
  });

  it("sets frameHasImage from imagePath presence, not from status", () => {
    // WHY: the panel shows a thumbnail iff there's a rendered image path; the boolean must
    // track imagePath, so the chat doesn't claim an image exists when only the status is set.
    const input = makePopulatedInput({
      clipCount: 2,
      frames: [
        makeFrame(1, { status: "done", imagePath: "frames/proj-1/kf_01.png" }),
        makeFrame(2, { status: "done", imagePath: null }),
      ],
    });
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots[0].frameHasImage).toBe(true);
    expect(snapshot.slots[1].frameHasImage).toBe(false);
  });
});

describe("buildStudioSnapshot — truncation (Rule 6 token budget)", () => {
  it("truncates over-long sceneDescription and framePrompt to the cap with an ellipsis", () => {
    // WHY: an un-capped prompt could blow the chat token budget; the cap keeps each slot
    // small. The ellipsis marks that the text was cut (not silently dropped whole).
    const longText = "x".repeat(SNAPSHOT_TEXT_CAP + 50);
    const input = makePopulatedInput({
      clipCount: 1,
      scenes: [makeScene(1, { sceneDescription: longText })],
      frames: [makeFrame(1, { imagePrompt: longText })],
      clips: [makeClip(1)],
    });
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots[0].sceneDescription).toHaveLength(SNAPSHOT_TEXT_CAP + 1); // cap + "…"
    expect(snapshot.slots[0].sceneDescription.endsWith("…")).toBe(true);
    expect(snapshot.slots[0].framePrompt).toHaveLength(SNAPSHOT_TEXT_CAP + 1);
    expect(snapshot.slots[0].framePrompt.endsWith("…")).toBe(true);
  });

  it("leaves text at or below the cap unchanged (no spurious ellipsis)", () => {
    // WHY: only over-long text should be marked truncated; a normal-length brief must arrive
    // verbatim so the chat reads the real content.
    const exactText = "y".repeat(SNAPSHOT_TEXT_CAP);
    const input = makePopulatedInput({
      clipCount: 1,
      scenes: [makeScene(1, { sceneDescription: exactText })],
      frames: [makeFrame(1)],
      clips: [makeClip(1)],
    });
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots[0].sceneDescription).toBe(exactText);
    expect(snapshot.slots[0].sceneDescription.endsWith("…")).toBe(false);
  });
});

describe("buildStudioSnapshot — empty / partial projects", () => {
  it("yields a zero-slot snapshot (not a throw) for a fully empty pre-Generate project", () => {
    // WHY: a brand-new project has no scenes/frames/clips; the chat should read "no pipeline
    // yet", and the serializer must degrade gracefully rather than crash the send path.
    const input: StudioSnapshotInput = {
      activeProjectId: "proj-empty",
      reelSec: 60,
      clipCount: 4,
      selection: NO_SELECTION,
      scenes: [],
      frames: [],
      clips: [],
    };
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots).toEqual([]);
    expect(snapshot.activeProjectId).toBe("proj-empty");
    expect(snapshot.clipCount).toBe(4);
  });

  it("fills defensible defaults for a slot whose frame/clip row is missing", () => {
    // WHY: scenes can exist before the frame/clip skeleton is scaffolded; a missing row must
    // read as 'blank'/no-image/0s, never as undefined leaking into the serialized snapshot.
    const input: StudioSnapshotInput = {
      activeProjectId: "proj-partial",
      reelSec: 30,
      clipCount: 2,
      selection: NO_SELECTION,
      scenes: [makeScene(1), makeScene(2)],
      frames: [makeFrame(1, { status: "done", imagePath: "p.png" })], // slot 2 frame missing
      clips: [], // both clips missing
    };
    const snapshot = buildStudioSnapshot(input);
    expect(snapshot.slots).toHaveLength(2);
    expect(snapshot.slots[1].frameStatus).toBe("blank");
    expect(snapshot.slots[1].frameHasImage).toBe(false);
    expect(snapshot.slots[1].framePrompt).toBe("");
    expect(snapshot.slots[0].clipStatus).toBe("blank");
    expect(snapshot.slots[0].clipDurationSec).toBe(0);
  });

  it("is pure — same input yields a deep-equal snapshot and does not mutate the input", () => {
    // WHY: the serializer must be a pure projection (no clock/IO/mutation) so it can run on
    // every send-time without side effects and is trivially testable (phase Engineering lens).
    const input = makePopulatedInput({ clipCount: 3 });
    const inputSnapshotBefore = JSON.stringify(input);
    const first = buildStudioSnapshot(input);
    const second = buildStudioSnapshot(input);
    expect(first).toEqual(second);
    expect(JSON.stringify(input)).toBe(inputSnapshotBefore);
  });
});

describe("studioSnapshotSchema — boundary validation", () => {
  it("accepts a valid snapshot produced by the serializer", () => {
    // WHY: the schema is the API gate in SP3; it must accept exactly what the serializer
    // emits, or every real chat send would 400.
    const snapshot = buildStudioSnapshot(makePopulatedInput({ clipCount: 4 }));
    expect(studioSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("accepts a zero-slot snapshot (empty pre-Generate project)", () => {
    const snapshot = buildStudioSnapshot({
      activeProjectId: "proj-empty",
      reelSec: 60,
      clipCount: 4,
      selection: NO_SELECTION,
      scenes: [],
      frames: [],
      clips: [],
    });
    expect(studioSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("rejects a slot whose frameStatus is not a PipelineStatus", () => {
    // WHY: the snapshot is client-supplied and advisory; an invalid status must be rejected
    // at the boundary, never trusted into the chat context (Rule 12 — fail loud, don't coerce).
    const snapshot = buildStudioSnapshot(makePopulatedInput({ clipCount: 2 }));
    const tampered = {
      ...snapshot,
      slots: snapshot.slots.map((slot, slotOffset) =>
        slotOffset === 0 ? { ...slot, frameStatus: "exploded" } : slot,
      ),
    };
    const result = studioSnapshotSchema.safeParse(tampered);
    expect(result.success).toBe(false);
  });

  it("rejects a slot whose clipStatus is not a PipelineStatus", () => {
    const snapshot = buildStudioSnapshot(makePopulatedInput({ clipCount: 2 }));
    const tampered = {
      ...snapshot,
      slots: snapshot.slots.map((slot, slotOffset) =>
        slotOffset === 1 ? { ...slot, clipStatus: "not-a-status" } : slot,
      ),
    };
    expect(studioSnapshotSchema.safeParse(tampered).success).toBe(false);
  });

  it("rejects unknown top-level keys (strict shape at the boundary)", () => {
    // WHY: an advisory client payload must not smuggle extra fields the route then reads;
    // .strict() keeps the contract tight.
    const snapshot = buildStudioSnapshot(makePopulatedInput({ clipCount: 2 }));
    const result = studioSnapshotSchema.safeParse({ ...snapshot, sneakyExtraField: true });
    expect(result.success).toBe(false);
  });
});
