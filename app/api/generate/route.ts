import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { breakdownScenes, writeScript } from "@/lib/ai/claude";
import { createMessage, listMessagesByProject } from "@/lib/data/messages";
import { getProjectById } from "@/lib/data/projects";
import { scaffoldPipeline } from "@/lib/data/scaffold";
import { createScenes, deleteScenesByProject, type Scene } from "@/lib/data/scenes";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * `POST /api/generate` — the Generate button endpoint.
 *
 * For the active project it: (1) derives the brainstormed *idea* from the persisted
 * conversation, (2) calls Claude's `writeScript` then `breakdownScenes` to produce exactly
 * `clipCount` scenes, (3) persists the script as an assistant `conversation_message`, and
 * (4) **replaces** the project's scenes with the new `N` rows (`scene_index` 1..N). The
 * response returns the new scenes + the persisted script message so the UI can render them.
 *
 * Re-generating REPLACES (never duplicates): the project's existing scenes are deleted
 * before the new set is inserted — scoped to this `project_id` and gated by RLS.
 *
 * Auth/RLS mirrors `/api/chat` (reference SP2): the session user is resolved server-side
 * via `createSupabaseServerClient().auth.getUser()`, the cookie-bound client is passed into
 * every Phase 2 data-access call (no service-role in routes), and unauthenticated requests
 * get a `401` `ErrorResponse` (reference/api-contracts.md). Input is Zod-validated at the
 * boundary — no unvalidated value reaches the DB or `breakdownScenes`.
 */

/** Clip-count bounds (master-plan: 2..6 clips → one scene per clip). */
const MIN_CLIP_COUNT = 2;
const MAX_CLIP_COUNT = 6;
/** Reel-length bounds in seconds (master-plan: 10..60s reels). */
const MIN_REEL_SECONDS = 10;
const MAX_REEL_SECONDS = 60;

/**
 * Zod schema for the POST body: a project id (uuid), a sane reel length, and a clip count
 * within the locked 2..6 range. `int()` rejects fractional slot counts before they reach the
 * model or the DB.
 */
const generatePostBodySchema = z.object({
  projectId: z.string().uuid(),
  reelSec: z.number().int().min(MIN_REEL_SECONDS).max(MAX_REEL_SECONDS),
  clipCount: z.number().int().min(MIN_CLIP_COUNT).max(MAX_CLIP_COUNT),
});

/** Build the shared `ErrorResponse` JSON body (reference/api-contracts.md). */
function buildErrorResponse(
  errorCode: string,
  errorMessage: string,
  fixSuggestion: string,
): Record<string, unknown> {
  return {
    error_code: errorCode,
    error_message: errorMessage,
    fix_suggestion: fixSuggestion,
    timestamp_utc: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabaseClient = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabaseClient.auth.getUser();

  if (!user) {
    logger.warn("generate_unauthenticated", {
      fix_suggestion: "Sign in via the magic link; the session cookie was missing or expired.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "unauthenticated",
        "You must be signed in to generate a script.",
        "Sign in via the magic link, then retry.",
      ),
      { status: 401 },
    );
  }

  let parsedBody: z.infer<typeof generatePostBodySchema>;
  try {
    const rawBody = await request.json();
    parsedBody = generatePostBodySchema.parse(rawBody);
  } catch (validationError) {
    logger.error("generate_invalid_body", {
      ownerUserId: user.id,
      error_message: validationError instanceof Error ? validationError.message : "invalid body",
      fix_suggestion: "Send `{ projectId: <uuid>, reelSec: 10–60, clipCount: 2–6 }`.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "invalid_request_body",
        "The generate request body was invalid.",
        "Send `{ projectId: <uuid>, reelSec: 10–60, clipCount: 2–6 }`.",
      ),
      { status: 400 },
    );
  }

  const { projectId, reelSec, clipCount } = parsedBody;

  // Reason: confirm the caller owns this project before doing any expensive AI work. RLS
  // would block a cross-owner write anyway, but failing here returns a clean 404, not a 500.
  const project = await getProjectById(projectId, supabaseClient);
  if (!project) {
    logger.warn("generate_project_not_found", {
      ownerUserId: user.id,
      projectId,
      fix_suggestion: "Create the project first, or pass a project the signed-in user owns.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "project_not_found",
        "Project not found or not accessible.",
        "Create the project first, or pass a project the signed-in user owns.",
      ),
      { status: 404 },
    );
  }

  try {
    // 1) Derive the idea from the brainstorm. The user turns are the concept; we join them so
    //    the script reflects the whole conversation, falling back to the project name when the
    //    user clicks Generate before chatting.
    const conversation = await listMessagesByProject(projectId, supabaseClient);
    const userTurns = conversation
      .filter((message) => message.role === "user")
      .map((message) => message.body)
      .join("\n\n");
    const idea = userTurns.trim().length > 0 ? userTurns : project.projectName;

    // 2) Judgment: write the script, then break it into exactly `clipCount` scenes.
    const script = await writeScript(idea, reelSec, clipCount);
    const generatedScenes = await breakdownScenes(script, clipCount, reelSec);

    // 3) Persist the script as an assistant message (one row).
    const scriptMessage = await createMessage(
      { projectId, role: "assistant", body: script },
      supabaseClient,
    );

    // 4) Replace-not-duplicate: clear this project's existing scenes, then insert the new N.
    //    Project-scoped + RLS-bound, so re-generating never accumulates duplicate slots.
    await deleteScenesByProject(projectId, supabaseClient);
    const scenes: Scene[] = await createScenes(
      generatedScenes.map((scene) => ({
        projectId,
        sceneIndex: scene.sceneIndex,
        sceneTitle: scene.sceneTitle,
        sceneDescription: scene.sceneDescription,
        sceneSpanLabel: scene.sceneSpanLabel,
      })),
      supabaseClient,
    );

    // 5) Scaffold the 1:1:1 pipeline skeleton: N blank `frames` + N blank `clips` matching the
    //    scenes just created. Replace-not-duplicate + invariant-checked in `scaffoldPipeline`;
    //    threaded the same cookie-bound (RLS) client so it can only touch the caller's project.
    const { frames, clips } = await scaffoldPipeline(projectId, clipCount, reelSec, supabaseClient);

    logger.info("generate_succeeded", {
      ownerUserId: user.id,
      projectId,
      clipCount,
      sceneCount: scenes.length,
      frameCount: frames.length,
      clipCount_persisted: clips.length,
      scriptMessageId: scriptMessage.messageId,
    });
    return NextResponse.json({ scenes, scriptMessage, frames, clips }, { status: 201 });
  } catch (generateError) {
    logger.error("generate_route_failed", {
      ownerUserId: user.id,
      projectId,
      error_message: generateError instanceof Error ? generateError.message : "unknown error",
      fix_suggestion:
        "Check Claude SDK auth (CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY), the scene Zod shape, and RLS on `scenes` / `frames` / `clips`.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "generate_failed",
        "Failed to generate the script and scenes.",
        "Check the server logs, the Claude SDK auth, and RLS on `scenes` / `conversation_messages`.",
      ),
      { status: 500 },
    );
  }
}
