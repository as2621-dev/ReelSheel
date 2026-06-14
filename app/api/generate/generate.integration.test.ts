/**
 * Integration check for `POST /api/generate` against the LIVE local Supabase stack
 * (Phase 4 SP3 DoD).
 *
 * What it proves (Rule 9 — encode WHY):
 *  - Generating with `clipCount=4` persists **exactly four** `scenes` rows with `scene_index`
 *    1..4 and non-empty descriptions — the 1:1 scene-per-clip contract the pipeline relies on.
 *  - Exactly **one** assistant `conversation_messages` row (the script) is written per generate.
 *  - A **second** generate REPLACES, not duplicates: scenes stay at 4 (not 8) — the
 *    re-generation guarantee so the pipeline never accumulates stale slots.
 *  - An unauthenticated request returns `401` with the `ErrorResponse` shape.
 *
 * Boundaries mocked: `writeScript` + `breakdownScenes` (no real Claude/SDK call) and
 * `createSupabaseServerClient` (returns a service-role client carrying a stubbed authenticated
 * user). The route's real logic, Zod validation, and the data-access inserts/deletes all run
 * unchanged against the live DB.
 *
 * Requires env at run time (injected on the CLI, never read from .env.local):
 *   SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY, SUPABASE_TEST_USER_ID
 *     → from `supabase status -o env` + the seeded test user.
 * Skips loudly (Rule 12) if they are absent.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { GeneratedScene } from "@/lib/ai/schemas";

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

// Mock the judgment layer — never hit Claude. `breakdownScenes` honours the requested
// clipCount so the DoD's "exactly N scenes" assertion exercises the real persistence path.
const MOCK_SCRIPT = "MOCK_SCRIPT: a 60s cozy-barista reel — hook, build, payoff, end card.";
function buildMockScenes(clipCount: number): GeneratedScene[] {
  return Array.from({ length: clipCount }, (_unused, arrayIndex) => {
    const sceneIndex = arrayIndex + 1;
    return {
      sceneIndex,
      sceneTitle: `Scene ${sceneIndex}`,
      sceneDescription: `Mock description for scene ${sceneIndex} (non-empty).`,
      sceneSpanLabel: `${sceneIndex - 1}–${sceneIndex}s`,
    };
  });
}
vi.mock("@/lib/ai/claude", () => ({
  writeScript: vi.fn(async () => MOCK_SCRIPT),
  breakdownScenes: vi.fn(async (_script: string, clipCount: number) => buildMockScenes(clipCount)),
}));

// Mock the cookie-bound server client → return the service client with a stubbed signed-in user.
let stubbedUserId: string | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => {
    if (!serviceClient) {
      throw new Error("no service client (live stack env missing)");
    }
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
import { POST } from "./route";

const createdProjectIds: string[] = [];

afterAll(async () => {
  // Reason: clean up test-created projects (cascades to scenes/messages) so the DB stays tidy.
  if (serviceClient) {
    for (const projectId of createdProjectIds) {
      await serviceClient.from("projects").delete().eq("project_id", projectId);
    }
  }
});

describe.skipIf(!hasLiveStack)("POST /api/generate against live Supabase", () => {
  async function countScenes(projectId: string): Promise<number> {
    const { count, error } = await (serviceClient as SupabaseClient)
      .from("scenes")
      .select("scene_id", { count: "exact", head: true })
      .eq("project_id", projectId);
    if (error) {
      throw new Error(`countScenes failed: ${error.message}`);
    }
    return count ?? 0;
  }

  async function countAssistantMessages(projectId: string): Promise<number> {
    const { count, error } = await (serviceClient as SupabaseClient)
      .from("conversation_messages")
      .select("message_id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("role", "assistant");
    if (error) {
      throw new Error(`countAssistantMessages failed: ${error.message}`);
    }
    return count ?? 0;
  }

  function generateRequest(projectId: string): NextRequest {
    return new NextRequest("http://localhost/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, reelSec: 60, clipCount: 4 }),
    });
  }

  // Reason: several live-DB round-trips per call (write script + delete + insert 4); allow
  // headroom so a slow local stack doesn't flake the DoD proof.
  it("clipCount=4 → exactly 4 scenes (index 1..4, non-empty) + one script message; re-generate replaces", async () => {
    stubbedUserId = SEEDED_USER_ID;

    const { data: project, error: projectError } = await (serviceClient as SupabaseClient)
      .from("projects")
      .insert({ owner_user_id: SEEDED_USER_ID, project_name: "sp3 generate itest" })
      .select()
      .single();
    expect(projectError).toBeNull();
    const projectId = (project as { project_id: string }).project_id;
    createdProjectIds.push(projectId);

    // --- First generate ---
    const firstResponse = await POST(generateRequest(projectId));
    expect(firstResponse.status).toBe(201);
    const firstPayload = (await firstResponse.json()) as {
      scenes: { sceneIndex: number; sceneDescription: string }[];
      scriptMessage: { role: string; body: string };
    };
    expect(firstPayload.scenes).toHaveLength(4);
    expect(firstPayload.scriptMessage.role).toBe("assistant");
    expect(firstPayload.scriptMessage.body).toBe(MOCK_SCRIPT);

    // Persisted scenes: exactly 4, scene_index 1..4, non-empty descriptions.
    const { data: sceneRows, error: sceneError } = await (serviceClient as SupabaseClient)
      .from("scenes")
      .select("scene_index, scene_description")
      .eq("project_id", projectId)
      .order("scene_index", { ascending: true });
    expect(sceneError).toBeNull();
    const rows = sceneRows as { scene_index: number; scene_description: string }[];
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.scene_index)).toEqual([1, 2, 3, 4]);
    for (const row of rows) {
      expect(row.scene_description.trim().length).toBeGreaterThan(0);
    }

    // Exactly one assistant (script) message after the first generate.
    expect(await countAssistantMessages(projectId)).toBe(1);

    // --- Second generate: REPLACE, not duplicate ---
    const secondResponse = await POST(generateRequest(projectId));
    expect(secondResponse.status).toBe(201);
    const secondPayload = (await secondResponse.json()) as { scenes: unknown[] };
    expect(secondPayload.scenes).toHaveLength(4);

    // Scenes stay at 4 (replaced), not 8 (duplicated).
    expect(await countScenes(projectId)).toBe(4);
  }, 30000);

  it("returns 401 ErrorResponse when unauthenticated", async () => {
    stubbedUserId = null;

    const request = new NextRequest("http://localhost/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: "00000000-0000-0000-0000-000000000000",
        reelSec: 60,
        clipCount: 4,
      }),
    });
    const response = await POST(request);

    expect(response.status).toBe(401);
    const payload = (await response.json()) as Record<string, unknown>;
    expect(payload.error_code).toBe("unauthenticated");
    expect(typeof payload.error_message).toBe("string");
    expect(typeof payload.timestamp_utc).toBe("string");
  });
});
