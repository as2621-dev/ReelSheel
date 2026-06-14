/**
 * Integration check for the pipeline scaffold (Phase 4 SP4 DoD) against the LIVE local Supabase
 * stack, driven through the real `POST /api/generate` route.
 *
 * What it proves (Rule 9 — encode WHY):
 *  - Generating with `clipCount=4` scaffolds **exactly four** `frames` (`frame_index` 1..4,
 *    `batch_key` kf_01..kf_04, status `blank`) and **four** `clips` (`clip_index` 1..4,
 *    `source_frame_index === clip_index`, status `blank`) — the 1:1:1 slot skeleton the whole
 *    pipeline depends on (`clip[i].source_frame_index === i`).
 *  - `assertPipelineInvariants` passes on the persisted rows mapped back to descriptors — the
 *    skeleton the DB holds is exactly the canonical slot mapping, not a mis-mapped variant.
 *  - Re-generating with a NEW clip count (6) REPLACES the skeleton (6 frames / 6 clips, NOT 10) —
 *    the replace-not-duplicate guarantee, project-scoped.
 *
 * Boundaries mocked: `writeScript` + `breakdownScenes` (no real Claude/SDK call) and
 * `createSupabaseServerClient` (returns a service-role client carrying a stubbed authenticated
 * user). The route's real logic, the Zod validation, the scene inserts, and `scaffoldPipeline`'s
 * delete+insert all run unchanged against the live DB.
 *
 * Requires env at run time (injected on the CLI, never read from .env.local):
 *   SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY, SUPABASE_TEST_USER_ID.
 * Skips loudly (Rule 12) if they are absent.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { GeneratedScene } from "@/lib/ai/schemas";
import { assertPipelineInvariants } from "@/lib/pipeline-math";

const SUPABASE_TEST_URL = process.env.SUPABASE_TEST_URL;
const SUPABASE_TEST_SERVICE_ROLE_KEY = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const SEEDED_USER_ID = process.env.SUPABASE_TEST_USER_ID ?? "";

const hasLiveStack = Boolean(SUPABASE_TEST_URL && SUPABASE_TEST_SERVICE_ROLE_KEY && SEEDED_USER_ID);

const serviceClient: SupabaseClient | null = hasLiveStack
  ? createClient(SUPABASE_TEST_URL as string, SUPABASE_TEST_SERVICE_ROLE_KEY as string, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Mock the judgment layer — never hit Claude. `breakdownScenes` honours the requested clipCount
// so the scaffold inserts exactly N frames/clips matching the scene count.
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
import { POST } from "@/app/api/generate/route";

const createdProjectIds: string[] = [];

afterAll(async () => {
  // Reason: deleting the project cascades to scenes/frames/clips/messages so the DB stays tidy.
  if (serviceClient) {
    for (const projectId of createdProjectIds) {
      await serviceClient.from("projects").delete().eq("project_id", projectId);
    }
  }
});

interface FrameProbe {
  frame_index: number;
  batch_key: string;
  status: string;
}
interface ClipProbe {
  clip_index: number;
  source_frame_index: number;
  status: string;
  duration_seconds: number;
}

describe.skipIf(!hasLiveStack)("scaffoldPipeline via POST /api/generate against live Supabase", () => {
  async function fetchFrames(projectId: string): Promise<FrameProbe[]> {
    const { data, error } = await (serviceClient as SupabaseClient)
      .from("frames")
      .select("frame_index, batch_key, status")
      .eq("project_id", projectId)
      .order("frame_index", { ascending: true });
    if (error) throw new Error(`fetchFrames failed: ${error.message}`);
    return data as FrameProbe[];
  }

  async function fetchClips(projectId: string): Promise<ClipProbe[]> {
    const { data, error } = await (serviceClient as SupabaseClient)
      .from("clips")
      .select("clip_index, source_frame_index, status, duration_seconds")
      .eq("project_id", projectId)
      .order("clip_index", { ascending: true });
    if (error) throw new Error(`fetchClips failed: ${error.message}`);
    return data as ClipProbe[];
  }

  function generateRequest(projectId: string, clipCount: number): NextRequest {
    return new NextRequest("http://localhost/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, reelSec: 60, clipCount }),
    });
  }

  it("clipCount=4 → 4 frames (kf_01..kf_04) + 4 clips (source_frame_index===clip_index); re-generate with 6 replaces", async () => {
    stubbedUserId = SEEDED_USER_ID;

    const { data: project, error: projectError } = await (serviceClient as SupabaseClient)
      .from("projects")
      .insert({ owner_user_id: SEEDED_USER_ID, project_name: "sp4 scaffold itest" })
      .select()
      .single();
    expect(projectError).toBeNull();
    const projectId = (project as { project_id: string }).project_id;
    createdProjectIds.push(projectId);

    // --- First generate: clipCount = 4 ---
    const firstResponse = await POST(generateRequest(projectId, 4));
    expect(firstResponse.status).toBe(201);
    const firstPayload = (await firstResponse.json()) as {
      frames: { frameIndex: number; batchKey: string }[];
      clips: { clipIndex: number; sourceFrameIndex: number }[];
    };
    // Response is additive: scenes/scriptMessage (SP3) + frames/clips (SP4).
    expect(firstPayload.frames).toHaveLength(4);
    expect(firstPayload.clips).toHaveLength(4);

    // Persisted frames: exactly 4, frame_index 1..4, batch_key kf_01..kf_04, all blank.
    const frames = await fetchFrames(projectId);
    expect(frames).toHaveLength(4);
    expect(frames.map((frame) => frame.frame_index)).toEqual([1, 2, 3, 4]);
    expect(frames.map((frame) => frame.batch_key)).toEqual(["kf_01", "kf_02", "kf_03", "kf_04"]);
    for (const frame of frames) {
      expect(frame.status).toBe("blank");
    }

    // Persisted clips: exactly 4, clip_index 1..4, source_frame_index === clip_index, all blank.
    const clips = await fetchClips(projectId);
    expect(clips).toHaveLength(4);
    expect(clips.map((clip) => clip.clip_index)).toEqual([1, 2, 3, 4]);
    for (const clip of clips) {
      // The heart of the DoD: clip[i].source_frame_index === i.
      expect(clip.source_frame_index).toBe(clip.clip_index);
      expect(clip.status).toBe("blank");
      // 60s / 4 clips = 15s per clip.
      expect(clip.duration_seconds).toBe(15);
    }

    // The persisted skeleton satisfies the canonical 1:1:1 invariants (Rule 12 — throws if not).
    assertPipelineInvariants(
      frames.map((frame) => ({ frameIndex: frame.frame_index, batchKey: frame.batch_key, status: "blank" })),
      clips.map((clip) => ({
        clipIndex: clip.clip_index,
        sourceFrameIndex: clip.source_frame_index,
        endFrameIndex: null,
        durationSeconds: clip.duration_seconds,
        trimInSeconds: 0,
        trimOutSeconds: clip.duration_seconds,
        status: "blank",
      })),
      4,
    );

    // --- Second generate: NEW clipCount = 6 → REPLACE (6/6), not accumulate (10/10) ---
    const secondResponse = await POST(generateRequest(projectId, 6));
    expect(secondResponse.status).toBe(201);

    const framesAfter = await fetchFrames(projectId);
    const clipsAfter = await fetchClips(projectId);
    expect(framesAfter).toHaveLength(6);
    expect(clipsAfter).toHaveLength(6);
    expect(framesAfter.map((frame) => frame.frame_index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(framesAfter.map((frame) => frame.batch_key)).toEqual([
      "kf_01",
      "kf_02",
      "kf_03",
      "kf_04",
      "kf_05",
      "kf_06",
    ]);
    for (const clip of clipsAfter) {
      expect(clip.source_frame_index).toBe(clip.clip_index);
      // 60s / 6 clips = 10s per clip.
      expect(clip.duration_seconds).toBe(10);
    }
  }, 30000);
});
