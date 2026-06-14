/**
 * Tests for the Phase 5 SP4 pipeline action tools (`tools.ts`).
 *
 * The data-access layer is **fully mocked** — no real DB call (reference/conventions.md: mock
 * the DB at the client boundary; CLAUDE.md Rule 9: encode WHY). These tests encode the
 * load-bearing trust rule: **the agent may act, but ONLY within the CHECK bounds and only via
 * the RLS-scoped data layer** — out-of-bounds input must fail loud (Rule 12), never be clamped,
 * and `selectSlot` must never write the DB.
 *
 * The `execute*` handlers are the single source of truth for bounds + execution (the SDK
 * `tool()` wrappers just call them), so testing the handlers directly is a deterministic proof
 * of what a model-proposed tool call resolves to — without depending on the model's
 * (non-deterministic) tool selection.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the data-access layer — no DB. Each fn is a spy a test can assert on / arrange.
const listScenesByProjectMock = vi.fn();
const updateSceneMock = vi.fn();
const listFramesByProjectMock = vi.fn();
const updateFrameMock = vi.fn();
const updateProjectMock = vi.fn();

vi.mock("@/lib/data/scenes", () => ({
  listScenesByProject: (...args: unknown[]) => listScenesByProjectMock(...args),
  updateScene: (...args: unknown[]) => updateSceneMock(...args),
}));
vi.mock("@/lib/data/frames", () => ({
  listFramesByProject: (...args: unknown[]) => listFramesByProjectMock(...args),
  updateFrame: (...args: unknown[]) => updateFrameMock(...args),
}));
vi.mock("@/lib/data/projects", () => ({
  updateProject: (...args: unknown[]) => updateProjectMock(...args),
}));

// The SDK is imported by tools.ts (for `createSdkMcpServer`/`tool`/`query`); stub it so the
// module loads without a real SDK. The handler tests never touch these.
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  createSdkMcpServer: vi.fn(() => ({ instance: {} })),
  tool: vi.fn((name: string) => ({ name })),
  query: vi.fn(),
}));

import {
  executeSelectSlot,
  executeSetReelConfig,
  executeUpdateFramePrompt,
  executeUpdateScene,
  type PipelineToolContext,
} from "./tools";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";

/** A fake RLS-scoped client sentinel — the handlers must pass THIS through to the data layer. */
const FAKE_CLIENT = { __rlsScoped: true } as unknown as PipelineToolContext["supabaseClient"];

/** Build a 4-slot context (clipCount=4) with the fake RLS client. */
function buildContext(overrides: Partial<PipelineToolContext> = {}): PipelineToolContext {
  return {
    projectId: PROJECT_ID,
    clipCount: 4,
    supabaseClient: FAKE_CLIENT,
    ...overrides,
  };
}

beforeEach(() => {
  listScenesByProjectMock.mockReset();
  updateSceneMock.mockReset();
  listFramesByProjectMock.mockReset();
  updateFrameMock.mockReset();
  updateProjectMock.mockReset();
});

describe("executeUpdateScene — happy path (the 'rewrite scene 2' turn)", () => {
  it("resolves a scene-2 edit to updateScene on the right row, via the RLS-scoped client", async () => {
    // WHY: a 'rewrite scene 2 about X' turn must reach the data layer's updateScene on the
    // ACTUAL row for slot 2 of THIS project — proving see→do closes through the existing CRUD,
    // not a second write path, and carrying the RLS-scoped client (so RLS gates the write).
    listScenesByProjectMock.mockResolvedValue([
      { sceneId: "scene-1", sceneIndex: 1 },
      { sceneId: "scene-2", sceneIndex: 2 },
      { sceneId: "scene-3", sceneIndex: 3 },
      { sceneId: "scene-4", sceneIndex: 4 },
    ]);
    updateSceneMock.mockResolvedValue({ sceneId: "scene-2" });

    const result = await executeUpdateScene(
      { sceneIndex: 2, description: "make it about cold brew at sunrise" },
      buildContext(),
    );

    expect(result.ok).toBe(true);
    expect(result.toolName).toBe("update_scene");
    // The slot index mapped to scene-2's row id, and the RLS-scoped client was passed through.
    expect(updateSceneMock).toHaveBeenCalledTimes(1);
    expect(updateSceneMock).toHaveBeenCalledWith(
      "scene-2",
      { sceneTitle: undefined, sceneDescription: "make it about cold brew at sunrise" },
      FAKE_CLIENT,
    );
    // Looked the row up via the RLS-scoped list (no second write path / no raw DB access).
    expect(listScenesByProjectMock).toHaveBeenCalledWith(PROJECT_ID, FAKE_CLIENT);
  });
});

describe("executeUpdateScene — failure: out-of-bounds slot index", () => {
  it("rejects sceneIndex 5 for a 4-slot reel without writing (fail loud, Rule 12)", async () => {
    // WHY: the model proposing an index past clipCount must be rejected server-side and surfaced
    // as an error — never silently applied to a non-existent slot.
    const result = await executeUpdateScene({ sceneIndex: 5, title: "X" }, buildContext({ clipCount: 4 }));

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/clipCount/i);
    expect(updateSceneMock).not.toHaveBeenCalled();
    expect(listScenesByProjectMock).not.toHaveBeenCalled();
  });

  it("rejects an updateScene with neither title nor description (no-op edit)", async () => {
    // WHY: an empty patch would be a silent no-op write — reject it so the model must specify
    // what to change.
    const result = await executeUpdateScene({ sceneIndex: 2 }, buildContext());
    expect(result.ok).toBe(false);
    expect(updateSceneMock).not.toHaveBeenCalled();
  });
});

describe("executeUpdateScene — edge: slot has no row yet", () => {
  it("reports a missing slot rather than writing when the scene row does not exist", async () => {
    // WHY: pre-Generate there are no scene rows; the tool must not invent one — it reports the
    // slot is missing so the model tells the user to Generate first.
    listScenesByProjectMock.mockResolvedValue([{ sceneId: "scene-1", sceneIndex: 1 }]);
    const result = await executeUpdateScene({ sceneIndex: 3, title: "X" }, buildContext());

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/slot 3/i);
    expect(updateSceneMock).not.toHaveBeenCalled();
  });
});

describe("executeUpdateFramePrompt", () => {
  it("maps a frame slot to its row and patches image_prompt via the RLS-scoped client", async () => {
    listFramesByProjectMock.mockResolvedValue([
      { frameId: "frame-1", frameIndex: 1 },
      { frameId: "frame-2", frameIndex: 2 },
    ]);
    updateFrameMock.mockResolvedValue({ frameId: "frame-2" });

    const result = await executeUpdateFramePrompt(
      { frameIndex: 2, imagePrompt: "wide shot, golden hour, 9:16" },
      buildContext({ clipCount: 4 }),
    );

    expect(result.ok).toBe(true);
    expect(updateFrameMock).toHaveBeenCalledWith(
      "frame-2",
      { imagePrompt: "wide shot, golden hour, 9:16" },
      FAKE_CLIENT,
    );
  });

  it("rejects an out-of-bounds frameIndex without writing", async () => {
    const result = await executeUpdateFramePrompt({ frameIndex: 0, imagePrompt: "x" }, buildContext());
    expect(result.ok).toBe(false);
    expect(updateFrameMock).not.toHaveBeenCalled();
    expect(listFramesByProjectMock).not.toHaveBeenCalled();
  });
});

describe("executeSetReelConfig — bounds are hard, never clamped (Rule 12)", () => {
  it("rejects clipCount 7 (out of the 2..6 CHECK bound) and does NOT write or clamp", async () => {
    // WHY: this is the load-bearing DoD case — an out-of-bounds clipCount must be rejected by
    // Zod and surfaced as an error message, not silently clamped to 6 or applied. If this ever
    // passes through, the agent has violated the CHECK bounds.
    const result = await executeSetReelConfig({ clipCount: 7 }, buildContext());

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Rejected/);
    expect(updateProjectMock).not.toHaveBeenCalled();
  });

  it("rejects reelSec 90 (out of the 10..60 bound)", async () => {
    const result = await executeSetReelConfig({ reelSec: 90 }, buildContext());
    expect(result.ok).toBe(false);
    expect(updateProjectMock).not.toHaveBeenCalled();
  });

  it("applies an in-bounds reelSec via updateProject (no inline DB path)", async () => {
    updateProjectMock.mockResolvedValue({ projectId: PROJECT_ID });
    const result = await executeSetReelConfig({ reelSec: 30 }, buildContext());

    expect(result.ok).toBe(true);
    expect(updateProjectMock).toHaveBeenCalledWith(
      PROJECT_ID,
      { reelLengthSeconds: 30, clipCount: undefined },
      FAKE_CLIENT,
    );
  });

  it("warns that slots are not re-scaffolded when clipCount changes (Rule 12 limitation)", async () => {
    // WHY: changing clip_count here does NOT rebuild the 1:1:1 skeleton; the message must say so
    // rather than imply slots were added/removed, so the user is not misled into inconsistency.
    updateProjectMock.mockResolvedValue({ projectId: PROJECT_ID });
    const result = await executeSetReelConfig({ clipCount: 5 }, buildContext());

    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/re-?scaffold|re-run Generate/i);
    expect(updateProjectMock).toHaveBeenCalledWith(
      PROJECT_ID,
      { reelLengthSeconds: undefined, clipCount: 5 },
      FAKE_CLIENT,
    );
  });

  it("rejects an empty setReelConfig (neither field)", async () => {
    const result = await executeSetReelConfig({}, buildContext());
    expect(result.ok).toBe(false);
    expect(updateProjectMock).not.toHaveBeenCalled();
  });
});

describe("executeSelectSlot — returns an instruction, never writes", () => {
  it("returns a selection instruction for a valid index WITHOUT any DB write", async () => {
    // WHY: selection is client-owned view state — the tool only tells the client which slot to
    // focus. It must not touch the DB (no updateScene/updateFrame/updateProject call).
    const result = await executeSelectSlot({ index: 3 }, buildContext());

    expect(result.ok).toBe(true);
    expect(result.toolName).toBe("select_slot");
    expect(result.selection).toEqual({ slotIndex: 3 });
    // The load-bearing assertion: no DB write of any kind happened.
    expect(updateSceneMock).not.toHaveBeenCalled();
    expect(updateFrameMock).not.toHaveBeenCalled();
    expect(updateProjectMock).not.toHaveBeenCalled();
    expect(listScenesByProjectMock).not.toHaveBeenCalled();
    expect(listFramesByProjectMock).not.toHaveBeenCalled();
  });

  it("rejects selectSlot index past clipCount without writing", async () => {
    const result = await executeSelectSlot({ index: 9 }, buildContext({ clipCount: 4 }));
    expect(result.ok).toBe(false);
    expect(result.selection).toBeUndefined();
    expect(updateSceneMock).not.toHaveBeenCalled();
  });
});
