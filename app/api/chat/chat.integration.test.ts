/**
 * Integration check for `POST /api/chat` + `GET /api/chat` against the LIVE local Supabase
 * stack (Phase 4 SP2 DoD).
 *
 * What it proves (Rule 9 — encode WHY):
 *  - A successful POST writes **exactly two** `conversation_messages` rows (the user turn +
 *    the assistant reply) — the 1-in/1-reply persistence contract the brainstorm loop relies on.
 *  - Reopening (a GET) reloads those persisted rows in chronological order.
 *  - An unauthenticated request returns `401` with the `ErrorResponse` shape (`error_code`,
 *    `error_message`, `timestamp_utc`).
 *
 * Boundaries mocked: `brainstormReply` (no real Claude/SDK call) and `createSupabaseServerClient`
 * (returns a service-role client carrying a stubbed authenticated user). The route's real logic,
 * Zod validation, and the data-access inserts all run unchanged against the live DB.
 *
 * Requires env at run time (injected on the CLI, never read from .env.local):
 *   SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY  → from `supabase status -o env`.
 * Skips loudly (Rule 12) if they are absent.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const SUPABASE_TEST_URL = process.env.SUPABASE_TEST_URL;
const SUPABASE_TEST_SERVICE_ROLE_KEY = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const SEEDED_USER_ID = process.env.SUPABASE_TEST_USER_ID ?? "";

const hasLiveStack = Boolean(SUPABASE_TEST_URL && SUPABASE_TEST_SERVICE_ROLE_KEY && SEEDED_USER_ID);

// A service-role client bypasses RLS so the test can both drive the route and verify rows.
const serviceClient: SupabaseClient | null = hasLiveStack
  ? createClient(SUPABASE_TEST_URL as string, SUPABASE_TEST_SERVICE_ROLE_KEY as string, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Mock the brainstorm judgment call — never hit Claude.
const MOCK_ASSISTANT_REPLY = "MOCK_REPLY: here is a 60s cozy-barista hook, build, payoff, end card.";
vi.mock("@/lib/ai/claude", () => ({
  brainstormReply: vi.fn(async () => MOCK_ASSISTANT_REPLY),
}));

// Mock the cookie-bound server client → return the service client with a stubbed signed-in user.
let stubbedUserId: string | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => {
    if (!serviceClient) {
      throw new Error("no service client (live stack env missing)");
    }
    // Reason: route reads the session via auth.getUser(); override it to inject the test user
    // while leaving every .from(...) query pointed at the live DB via the service client.
    const clientWithStubbedAuth = serviceClient as unknown as {
      auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
    };
    clientWithStubbedAuth.auth.getUser = async () => ({
      data: { user: stubbedUserId ? { id: stubbedUserId } : null },
    });
    return serviceClient;
  }),
}));

// Imported after the mocks so the route picks up the mocked modules.
import { GET, POST } from "./route";

const createdProjectIds: string[] = [];

afterAll(async () => {
  // Reason: clean up test-created projects (cascades to messages) so the live DB stays tidy.
  if (serviceClient) {
    for (const projectId of createdProjectIds) {
      await serviceClient.from("projects").delete().eq("project_id", projectId);
    }
  }
});

describe.skipIf(!hasLiveStack)("POST/GET /api/chat against live Supabase", () => {
  async function countMessages(projectId: string): Promise<number> {
    const { count, error } = await (serviceClient as SupabaseClient)
      .from("conversation_messages")
      .select("message_id", { count: "exact", head: true })
      .eq("project_id", projectId);
    if (error) {
      throw new Error(`countMessages failed: ${error.message}`);
    }
    return count ?? 0;
  }

  // Reason: several live-DB round-trips (insert → list → insert → count → GET) can exceed
  // Vitest's 5s default; allow headroom so a slow local stack doesn't flake the DoD proof.
  it("POST inserts exactly two rows (user + assistant) and returns the assistant text", async () => {
    stubbedUserId = SEEDED_USER_ID;

    const { data: project, error: projectError } = await (serviceClient as SupabaseClient)
      .from("projects")
      .insert({ owner_user_id: SEEDED_USER_ID, project_name: "sp2 chat itest" })
      .select()
      .single();
    expect(projectError).toBeNull();
    const projectId = (project as { project_id: string }).project_id;
    createdProjectIds.push(projectId);

    const before = await countMessages(projectId);

    const request = new NextRequest("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, body: "a cozy autumn barista reel, warm + unhurried" }),
    });
    const response = await POST(request);

    expect(response.status).toBe(201);
    const payload = (await response.json()) as { message: { role: string; body: string } };
    expect(payload.message.role).toBe("assistant");
    expect(payload.message.body).toBe(MOCK_ASSISTANT_REPLY);

    const after = await countMessages(projectId);
    expect(after - before).toBe(2);

    // GET reloads both persisted rows in chronological order (NextRequest for .nextUrl).
    const getRequest = new NextRequest(`http://localhost/api/chat?projectId=${projectId}`, {
      method: "GET",
    });
    const getResponse = await GET(getRequest);
    expect(getResponse.status).toBe(200);
    const getPayload = (await getResponse.json()) as { messages: { role: string; body: string }[] };
    expect(getPayload.messages).toHaveLength(2);
    expect(getPayload.messages[0].role).toBe("user");
    expect(getPayload.messages[1].role).toBe("assistant");
    expect(getPayload.messages[1].body).toBe(MOCK_ASSISTANT_REPLY);
  }, 20000);

  it("returns 401 ErrorResponse when unauthenticated", async () => {
    stubbedUserId = null;

    const request = new NextRequest("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "00000000-0000-0000-0000-000000000000", body: "hi" }),
    });
    const response = await POST(request);

    expect(response.status).toBe(401);
    const payload = (await response.json()) as Record<string, unknown>;
    expect(payload.error_code).toBe("unauthenticated");
    expect(typeof payload.error_message).toBe("string");
    expect(typeof payload.timestamp_utc).toBe("string");
  });
});
