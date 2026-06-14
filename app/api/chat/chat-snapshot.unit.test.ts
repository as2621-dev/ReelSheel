/**
 * Unit tests for the Phase 5 SP3 screen-aware wiring on `POST /api/chat`.
 *
 * These run WITHOUT a live Supabase stack and WITHOUT any real Claude/SDK call — every
 * boundary is mocked (reference/conventions.md: mock the LLM + DB at the client boundary;
 * CLAUDE.md Rule 9: encode WHY). The live-DB persistence contract is proved separately in
 * `chat.integration.test.ts` (skips loudly without env); here we isolate the new dispatch
 * logic the snapshot adds.
 *
 * What they prove (Rule 9 — the snapshot is advisory, not authoritative; degrade gracefully;
 * the auth boundary holds):
 *  - A snapshot marking frame 3 `failed` reaches `brainstormReplyWithContext`, and the
 *    rendered context the model would read mentions frame 3 failed (screen-aware grounding).
 *  - A snapshot whose `activeProjectId` ≠ the request `projectId` → 400 (advisory, never an
 *    authorization/identity source — a mismatched snapshot is rejected, not trusted).
 *  - A request with NO snapshot still succeeds via the plain `brainstormReply` (graceful
 *    degrade — "no snapshot still works").
 *  - A present-but-malformed snapshot (fails Zod) → 400 (validated at the boundary).
 *  - An unauthenticated request still → 401 (Phase 4 auth boundary preserved).
 */

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrainstormMessage } from "@/lib/ai/claude";
import { renderStudioContext } from "@/lib/ai/studio-context";
import type { StudioSnapshot } from "@/lib/studio/snapshot";

// Valid RFC-4122 v4 UUIDs (Zod v4's `.uuid()` enforces version + variant nibbles).
const REQUEST_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PROJECT_ID = "99999999-9999-4999-8999-999999999999";

// Mock the judgment layer. The plain (no-snapshot) reply still comes from `@/lib/ai/claude`;
// the screen-aware path now runs the SP4 tool-enabled reply from `@/lib/ai/tools`
// (`brainstormReplyWithTools`). Each returns a deterministic marker so a test can assert WHICH
// path the route took (screen-aware+tools vs plain).
const PLAIN_REPLY = "PLAIN_REPLY";
const CONTEXT_REPLY = "CONTEXT_REPLY";
const brainstormReplyMock = vi.fn(async (_messages: BrainstormMessage[]) => PLAIN_REPLY);
const brainstormReplyWithToolsMock = vi.fn(
  async (_messages: BrainstormMessage[], _snapshot: StudioSnapshot, _context: unknown) => ({
    assistantText: CONTEXT_REPLY,
    toolResults: [],
  }),
);
vi.mock("@/lib/ai/claude", () => ({
  brainstormReply: (messages: BrainstormMessage[]) => brainstormReplyMock(messages),
}));
vi.mock("@/lib/ai/tools", () => ({
  brainstormReplyWithTools: (messages: BrainstormMessage[], snapshot: StudioSnapshot, context: unknown) =>
    brainstormReplyWithToolsMock(messages, snapshot, context),
}));

// Mock the data-access layer — no DB. The project lookup succeeds; message writes/reads are
// no-ops that return plausible shapes so the route reaches the reply dispatch under test.
vi.mock("@/lib/data/projects", () => ({
  // `clipCount` is the server-trusted slot bound the route passes into the tool context (SP4).
  getProjectById: vi.fn(async (projectId: string) => ({ projectId, projectName: "test", clipCount: 4 })),
}));
vi.mock("@/lib/data/messages", () => ({
  createMessage: vi.fn(async (input: { role: string; body: string }) => ({
    messageId: "msg-1",
    role: input.role,
    body: input.body,
  })),
  listMessagesByProject: vi.fn(async () => [{ messageId: "msg-0", role: "user", body: "hello" }]),
}));

// Mock the cookie-bound server client → inject the signed-in user (or null for the 401 case).
let stubbedUserId: string | null = "user-1";
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: stubbedUserId ? { id: stubbedUserId } : null } }),
    },
  })),
}));

// Imported after the mocks so the route picks up the mocked modules.
import { POST } from "./route";

/** Build a faithful 4-slot snapshot, optionally marking one slot's frame `failed`. */
function buildSnapshotFixture(
  options: { projectId?: string; failedSlotIndex?: number } = {},
): StudioSnapshot {
  const projectId = options.projectId ?? REQUEST_PROJECT_ID;
  const slots = [1, 2, 3, 4].map((slotIndex) => ({
    slotIndex,
    sceneTitle: `Scene ${slotIndex}`,
    sceneDescription: `Description for scene ${slotIndex}.`,
    frameStatus: (slotIndex === options.failedSlotIndex ? "failed" : "done") as StudioSnapshot["slots"][number]["frameStatus"],
    frameHasImage: slotIndex !== options.failedSlotIndex,
    framePrompt: `Prompt ${slotIndex}`,
    clipStatus: "done" as StudioSnapshot["slots"][number]["clipStatus"],
    clipDurationSec: 15,
  }));
  return {
    activeProjectId: projectId,
    reelSec: 60,
    clipCount: 4,
    selection: {
      activePanel: "frames",
      selectedSceneIndex: null,
      selectedFrameIndex: 3,
      selectedClipIndex: null,
    },
    slots,
  };
}

function postRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  stubbedUserId = "user-1";
  brainstormReplyMock.mockClear();
  brainstormReplyWithToolsMock.mockClear();
});

describe("POST /api/chat — screen-aware snapshot dispatch (SP3)", () => {
  it("routes a frame-3-failed snapshot to the screen-aware tool path, and the rendered context names frame 3 failed", async () => {
    // WHY: the snapshot is the only screen channel — a `failed` frame the user is looking at
    // must reach the model as context (now via the SP4 tool-enabled path), so the reply can be
    // grounded in that exact state and the agent can act on it.
    const snapshot = buildSnapshotFixture({ failedSlotIndex: 3 });
    const response = await POST(postRequest({ projectId: REQUEST_PROJECT_ID, body: "what's wrong with frame 3?", snapshot }));

    expect(response.status).toBe(201);
    const payload = (await response.json()) as { message: { body: string }; toolResults: unknown[] };
    expect(payload.message.body).toBe(CONTEXT_REPLY);
    // `toolResults` is additive (SP4): present even when no tool ran this turn.
    expect(Array.isArray(payload.toolResults)).toBe(true);

    // Screen-aware tool path was taken (not the plain path).
    expect(brainstormReplyWithToolsMock).toHaveBeenCalledTimes(1);
    expect(brainstormReplyMock).not.toHaveBeenCalled();

    // The route passed the server-trusted clipCount from the owned project into the tool context.
    const toolContext = brainstormReplyWithToolsMock.mock.calls[0][2] as { projectId: string; clipCount: number };
    expect(toolContext.projectId).toBe(REQUEST_PROJECT_ID);
    expect(toolContext.clipCount).toBe(4);

    // The snapshot that reached the model carries slot 3 frameStatus=failed...
    const receivedSnapshot = brainstormReplyWithToolsMock.mock.calls[0][1];
    const slotThree = receivedSnapshot.slots.find((slot) => slot.slotIndex === 3);
    expect(slotThree?.frameStatus).toBe("failed");

    // ...and the context the model would actually read mentions frame 3 + failed.
    const renderedContext = renderStudioContext(receivedSnapshot);
    expect(renderedContext).toMatch(/Slot 3/);
    expect(renderedContext).toMatch(/failed/);
  });

  it("returns 400 when the snapshot's projectId does not match the request projectId (advisory, not authoritative)", async () => {
    // WHY: a client-supplied snapshot is advisory context. If it describes a different project
    // than the one being chatted in, it must be rejected — never trusted to redirect the reply.
    const snapshot = buildSnapshotFixture({ projectId: OTHER_PROJECT_ID });
    const response = await POST(postRequest({ projectId: REQUEST_PROJECT_ID, body: "hi", snapshot }));

    expect(response.status).toBe(400);
    const payload = (await response.json()) as Record<string, unknown>;
    expect(payload.error_code).toBe("snapshot_project_mismatch");
    expect(typeof payload.timestamp_utc).toBe("string");
    // No reply path runs on a rejected snapshot.
    expect(brainstormReplyWithToolsMock).not.toHaveBeenCalled();
    expect(brainstormReplyMock).not.toHaveBeenCalled();
  });

  it("succeeds with the plain reply when no snapshot is sent (graceful degrade)", async () => {
    // WHY: the screen channel is optional — a request with no snapshot must still work,
    // falling back to the empty-context brainstorm reply.
    const response = await POST(postRequest({ projectId: REQUEST_PROJECT_ID, body: "just brainstorm with me" }));

    expect(response.status).toBe(201);
    const payload = (await response.json()) as { message: { body: string } };
    expect(payload.message.body).toBe(PLAIN_REPLY);
    expect(brainstormReplyMock).toHaveBeenCalledTimes(1);
    expect(brainstormReplyWithToolsMock).not.toHaveBeenCalled();
  });

  it("returns 400 when a snapshot is present but malformed (fails Zod at the boundary)", async () => {
    // WHY: a present-but-invalid snapshot is a client bug, not a degrade path — reject it at
    // the boundary rather than read a malformed shape as context.
    const malformedSnapshot = { activeProjectId: REQUEST_PROJECT_ID, reelSec: 60, clipCount: 4 };
    const response = await POST(
      postRequest({ projectId: REQUEST_PROJECT_ID, body: "hi", snapshot: malformedSnapshot }),
    );

    expect(response.status).toBe(400);
    const payload = (await response.json()) as Record<string, unknown>;
    expect(payload.error_code).toBe("invalid_request_body");
    expect(brainstormReplyWithToolsMock).not.toHaveBeenCalled();
    expect(brainstormReplyMock).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated, regardless of snapshot (Phase 4 auth boundary preserved)", async () => {
    // WHY: the snapshot's slot facts are never an identity source — an unauthenticated caller
    // is rejected before any reply, even with a perfectly valid snapshot.
    stubbedUserId = null;
    const snapshot = buildSnapshotFixture();
    const response = await POST(postRequest({ projectId: REQUEST_PROJECT_ID, body: "hi", snapshot }));

    expect(response.status).toBe(401);
    const payload = (await response.json()) as Record<string, unknown>;
    expect(payload.error_code).toBe("unauthenticated");
    expect(brainstormReplyWithToolsMock).not.toHaveBeenCalled();
  });
});
