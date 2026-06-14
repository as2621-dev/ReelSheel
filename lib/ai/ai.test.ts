/**
 * Tests for the Claude Agent SDK judgment layer (`claude.ts` + `schemas.ts`).
 *
 * The Agent SDK is **fully mocked** — no real SDK/API call is made (reference/conventions.md:
 * mock the LLM at the client boundary; CLAUDE.md Rule 9: encode WHY).
 *
 * These tests encode the load-bearing product rule: a scene breakdown must yield **exactly
 * `clipCount` scenes** (the 1:1:1 scene→clip invariant from api-contracts.md). The happy
 * path proves a good model response validates into a `Scene[]` of the right length with
 * deterministic 1..N indices; the failure/edge paths prove malformed output and a wrong
 * scene count are rejected (Zod throws) rather than silently scaffolding a broken pipeline.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the Agent SDK before importing the module under test. `query` is replaced with a
// vi.fn() whose return value each test sets via `mockQueryResult`.
const mockQuery = vi.fn();
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (params: unknown) => mockQuery(params),
}));

import { brainstormReply, breakdownScenes, writeScript } from "./claude";

/**
 * Make `query()` return an async generator that yields a single successful `result`
 * message carrying `text` — the shape the real SDK emits (sdk.d.ts: SDKResultSuccess).
 */
function mockQueryResult(text: string): void {
  mockQuery.mockReturnValue(
    (async function* () {
      yield { type: "result", subtype: "success", result: text };
    })(),
  );
}

beforeEach(() => {
  mockQuery.mockReset();
});

describe("breakdownScenes — happy path", () => {
  it("validates a good model response into a Scene[] of length clipCount", async () => {
    // WHY: clip_count=4 must produce exactly 4 scenes, indexed 1..4 in playback order —
    // this is the 1:1:1 contract the whole pipeline scaffolds against.
    const goodResponse = JSON.stringify({
      scenes: [
        { sceneTitle: "Cold open", sceneDescription: "A barista pours cold brew over ice in a sunlit kitchen." },
        { sceneTitle: "The problem", sceneDescription: "Bitter store-bought cans line a cluttered counter." },
        { sceneTitle: "The method", sceneDescription: "Coarse grounds steep in a mason jar overnight." },
        { sceneTitle: "Payoff", sceneDescription: "A smooth glass of cold brew, garnished with mint, held up." },
      ],
    });
    mockQueryResult(goodResponse);

    const scenes = await breakdownScenes("a script about cold brew", 4, 60);

    expect(scenes).toHaveLength(4);
    expect(scenes.map((scene) => scene.sceneIndex)).toEqual([1, 2, 3, 4]);
    expect(scenes.every((scene) => scene.sceneDescription.length > 0)).toBe(true);
    // Span labels are deterministic (Rule 5): 60s / 4 clips = 15s each.
    expect(scenes[0].sceneSpanLabel).toBe("0–15s");
    expect(scenes[3].sceneSpanLabel).toBe("45–60s");
    expect(mockQuery).toHaveBeenCalledOnce();
  });
});

describe("breakdownScenes — failure: malformed model output", () => {
  it("throws when the model returns non-JSON text", async () => {
    // WHY: the model must return JSON only; prose output must fail loud, not be persisted.
    mockQueryResult("Sure! Here are your scenes: first the barista...");
    await expect(breakdownScenes("a script", 4, 60)).rejects.toThrow(/not valid JSON/);
  });

  it("throws (Zod) when a scene is missing required fields", async () => {
    // WHY: a blank/partial scene description would scaffold an empty slot — reject it.
    const malformed = JSON.stringify({
      scenes: [
        { sceneTitle: "Cold open" }, // missing sceneDescription
        { sceneTitle: "B", sceneDescription: "ok" },
        { sceneTitle: "C", sceneDescription: "ok" },
        { sceneTitle: "D", sceneDescription: "ok" },
      ],
    });
    mockQueryResult(malformed);
    await expect(breakdownScenes("a script", 4, 60)).rejects.toThrow();
  });
});

describe("breakdownScenes — edge: wrong scene count", () => {
  it("rejects a response with fewer scenes than clipCount (1:1:1 invariant)", async () => {
    // WHY: 3 scenes for a 4-clip reel breaks scenes.length === clip_count — Zod must throw.
    const tooFew = JSON.stringify({
      scenes: [
        { sceneTitle: "A", sceneDescription: "ok" },
        { sceneTitle: "B", sceneDescription: "ok" },
        { sceneTitle: "C", sceneDescription: "ok" },
      ],
    });
    mockQueryResult(tooFew);
    await expect(breakdownScenes("a script", 4, 60)).rejects.toThrow(/exactly 4 scenes/);
  });

  it("rejects a response with more scenes than clipCount", async () => {
    const tooMany = JSON.stringify({
      scenes: [
        { sceneTitle: "A", sceneDescription: "ok" },
        { sceneTitle: "B", sceneDescription: "ok" },
        { sceneTitle: "C", sceneDescription: "ok" },
      ],
    });
    mockQueryResult(tooMany);
    await expect(breakdownScenes("a script", 2, 60)).rejects.toThrow(/exactly 2 scenes/);
  });
});

describe("breakdownScenes — failure: SDK error result", () => {
  it("throws when the SDK emits a non-success result", async () => {
    mockQuery.mockReturnValue(
      (async function* () {
        yield { type: "result", subtype: "error_during_execution", result: "" };
      })(),
    );
    await expect(breakdownScenes("a script", 4, 60)).rejects.toThrow();
  });
});

describe("runTextQuery retry (Bug 2)", () => {
  it("retries a transient error_max_turns result, then succeeds", async () => {
    // WHY: with maxTurns headroom + a bounded retry, a single intermittent `error_max_turns`
    // (preamble turn / rate-limit backoff) must not hard-fail Generate — it must retry and land
    // its terminal success rather than 500ing the writeScript call.
    mockQuery
      .mockReturnValueOnce(
        (async function* () {
          yield { type: "result", subtype: "error_max_turns", result: "" };
        })(),
      )
      .mockReturnValueOnce(
        (async function* () {
          yield { type: "result", subtype: "success", result: "Recovered script." };
        })(),
      );

    const script = await writeScript("cold brew", 30, 3);
    expect(script).toBe("Recovered script.");
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("gives up after exhausting retries on a persistent error_max_turns", async () => {
    // WHY: a transient subtype that never recovers must still fail loud (Rule 12), not hang or
    // return empty — bounded at QUERY_MAX_RETRIES + 1 = 3 attempts. Use mockImplementation so a
    // FRESH (un-exhausted) generator is returned on every attempt.
    mockQuery.mockImplementation(() =>
      (async function* () {
        yield { type: "result", subtype: "error_max_turns", result: "" };
      })(),
    );
    await expect(writeScript("cold brew", 30, 3)).rejects.toThrow(/error_max_turns/);
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });
});

describe("writeScript", () => {
  it("returns the model's script text", async () => {
    mockQueryResult("  Hook: cold brew at home.\nBeat 2...\n  ");
    const script = await writeScript("cold brew", 30, 3);
    expect(script).toBe("Hook: cold brew at home.\nBeat 2...");
    expect(mockQuery).toHaveBeenCalledOnce();
  });
});

describe("brainstormReply", () => {
  it("returns the assistant reply text for the conversation", async () => {
    mockQueryResult("Great idea — let's open on the pour for an instant hook.");
    const reply = await brainstormReply([{ role: "user", body: "I want a reel about cold brew at home." }]);
    expect(reply).toBe("Great idea — let's open on the pour for an instant hook.");
    expect(mockQuery).toHaveBeenCalledOnce();
  });
});
