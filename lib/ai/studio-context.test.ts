/**
 * Tests for the Studio context renderer (`studio-context.ts`) and the screen-aware brainstorm
 * path (`brainstormReplyWithContext` in `claude.ts`).
 *
 * The Agent SDK is **fully mocked** — no real SDK/API call is made (mirrors `ai.test.ts`;
 * CLAUDE.md Rule 9: encode WHY). These tests encode the load-bearing screen-awareness rules:
 *   - the model must SEE the right slot and the right per-slot statuses (so it answers about
 *     *this* reel in *this* state),
 *   - an oversized snapshot must be summarized below the budget and the truncation logged —
 *     never silently dropped (Rule 6 + Rule 12),
 *   - an empty snapshot must read as "no pipeline yet", not garbage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelineStatus } from "@/types/database";
import { logger } from "../logger";
import type { StudioSnapshot, StudioSnapshotSlot, StudioSelection } from "../studio/snapshot";
import { STUDIO_CONTEXT_MAX_CHARS, renderStudioContext } from "./studio-context";

// Mock the Agent SDK before importing the module under test (mirrors ai.test.ts).
const mockQuery = vi.fn();
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (params: unknown) => mockQuery(params),
}));

import { brainstormReplyWithContext } from "./claude";

/** Yield a single successful `result` message — the shape the real SDK emits. */
function mockQueryResult(text: string): void {
  mockQuery.mockReturnValue(
    (async function* () {
      yield { type: "result", subtype: "success", result: text };
    })(),
  );
}

const NULL_SELECTION: StudioSelection = {
  activePanel: null,
  selectedSceneIndex: null,
  selectedFrameIndex: null,
  selectedClipIndex: null,
};

/** Build a slot with sensible defaults overridden by `overrides`. */
function makeSlot(slotIndex: number, overrides: Partial<StudioSnapshotSlot> = {}): StudioSnapshotSlot {
  return {
    slotIndex,
    sceneTitle: `Scene ${slotIndex}`,
    sceneDescription: `Description for slot ${slotIndex}.`,
    frameStatus: "blank" as PipelineStatus,
    frameHasImage: false,
    framePrompt: `Prompt for slot ${slotIndex}.`,
    clipStatus: "blank" as PipelineStatus,
    clipDurationSec: 5,
    ...overrides,
  };
}

/** Build a snapshot with sensible defaults overridden by `overrides`. */
function makeSnapshot(overrides: Partial<StudioSnapshot> = {}): StudioSnapshot {
  return {
    activeProjectId: "proj-uuid-1",
    reelSec: 60,
    clipCount: 4,
    selection: NULL_SELECTION,
    slots: [makeSlot(1), makeSlot(2), makeSlot(3), makeSlot(4)],
    ...overrides,
  };
}

beforeEach(() => {
  mockQuery.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("renderStudioContext — selection + statuses", () => {
  it("names the selected slot and reflects a failed frame status", () => {
    // WHY: the whole point of screen-aware chat is that the model sees the slot the user is
    // looking at AND its real status — if frame 3 failed, the rendered context must say so,
    // otherwise the model would answer about the wrong/abstract state.
    const snapshot = makeSnapshot({
      selection: {
        activePanel: "frames",
        selectedSceneIndex: 3,
        selectedFrameIndex: 3,
        selectedClipIndex: null,
      },
      slots: [
        makeSlot(1),
        makeSlot(2),
        makeSlot(3, { sceneTitle: "The reveal", frameStatus: "failed" as PipelineStatus }),
        makeSlot(4),
      ],
    });

    const context = renderStudioContext(snapshot);

    // The selected slot is explicitly called out.
    expect(context).toContain("Slot 3 <- SELECTED");
    expect(context).toContain("Selection: slot 3");
    expect(context).toContain('"The reveal"');
    // The failed frame status is reflected for that slot.
    expect(context).toMatch(/Slot 3 <- SELECTED.*frame=failed/);
    // Reel config is rendered.
    expect(context).toContain("60s across 4 clip(s)");
  });

  it("renders no SELECTED marker when nothing is selected", () => {
    const context = renderStudioContext(makeSnapshot());
    expect(context).not.toContain("<- SELECTED");
    expect(context).toContain("Selection: none");
  });
});

describe("renderStudioContext — empty snapshot", () => {
  it('renders a valid "no pipeline yet" context, not garbage or a throw', () => {
    // WHY: a brand-new / pre-Generate project has zero slots; the model must read "no
    // pipeline yet" rather than an empty/broken block.
    const empty = makeSnapshot({ slots: [] });
    const context = renderStudioContext(empty);
    expect(context).toContain("[CURRENT STUDIO SCREEN]");
    expect(context).toContain("none yet");
    expect(context.length).toBeLessThanOrEqual(STUDIO_CONTEXT_MAX_CHARS);
  });
});

describe("renderStudioContext — token budget (Rule 6 + Rule 12)", () => {
  it("truncates an oversized snapshot below the cap AND logs studio_context_truncated", () => {
    // WHY: an oversized snapshot must be summarized below the budget (Rule 6) and the
    // truncation must be surfaced via a structured log — never silently dropped (Rule 12).
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => undefined);

    const longText = "x".repeat(280); // upstream SNAPSHOT_TEXT_CAP-sized field
    const manySlots: StudioSnapshotSlot[] = Array.from({ length: 40 }, (_, position) =>
      makeSlot(position + 1, { sceneDescription: longText, framePrompt: longText }),
    );
    const oversized = makeSnapshot({
      clipCount: 40,
      selection: {
        activePanel: "frames",
        selectedSceneIndex: 1,
        selectedFrameIndex: 1,
        selectedClipIndex: null,
      },
      slots: manySlots,
    });

    const context = renderStudioContext(oversized);

    expect(context.length).toBeLessThanOrEqual(STUDIO_CONTEXT_MAX_CHARS);
    expect(warnSpy).toHaveBeenCalledWith("studio_context_truncated", expect.objectContaining({ totalSlots: 40 }));
    // The selected slot is NEVER summarized — it stays full-fidelity.
    expect(context).toContain("Slot 1 <- SELECTED");
    expect(context).not.toMatch(/Slot 1 <- SELECTED.*\[summarized\]/);
    // Some far slots WERE summarized (the truncation actually happened).
    expect(context).toContain("[summarized]");
  });

  it("does not log truncation when the snapshot fits under the cap", () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    renderStudioContext(makeSnapshot());
    expect(warnSpy).not.toHaveBeenCalledWith("studio_context_truncated", expect.anything());
  });
});

describe("renderStudioContext — determinism", () => {
  it("is deterministic for the same input", () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const snapshot = makeSnapshot();
    expect(renderStudioContext(snapshot)).toBe(renderStudioContext(snapshot));
  });
});

describe("brainstormReplyWithContext — SDK mocked", () => {
  it("injects the rendered screen context ahead of the conversation", async () => {
    // WHY: the context must actually reach the model — assert the prompt passed to the SDK
    // contains the screen block (selected slot) so the reply is grounded in the screen.
    mockQueryResult("Let's tighten slot 2's hook.");

    const snapshot = makeSnapshot({
      selection: {
        activePanel: "frames",
        selectedSceneIndex: 2,
        selectedFrameIndex: null,
        selectedClipIndex: null,
      },
      slots: [makeSlot(1), makeSlot(2, { sceneTitle: "The hook" }), makeSlot(3), makeSlot(4)],
    });

    const reply = await brainstormReplyWithContext([{ role: "user", body: "punch up this scene" }], snapshot);

    expect(reply).toBe("Let's tighten slot 2's hook.");
    expect(mockQuery).toHaveBeenCalledOnce();

    const passedPrompt = mockQuery.mock.calls[0][0].prompt as string;
    expect(passedPrompt).toContain("[CURRENT STUDIO SCREEN]");
    expect(passedPrompt).toContain("Slot 2 <- SELECTED");
    expect(passedPrompt).toContain("User: punch up this scene");
    // No real SDK/API call — the mock fully stands in.
  });
});
