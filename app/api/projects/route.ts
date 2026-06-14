import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createProject } from "@/lib/data/projects";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * `POST /api/projects` — create a project owned by the signed-in user.
 *
 * The reel-length / clip-count master-plan defaults (60s / 4 clips) are the *locked* M1
 * values; the DB also defaults them, but we set them explicitly so the contract is visible
 * at the boundary. The owner is always the session user resolved server-side (never trusted
 * from the request body), and RLS gates the insert to that owner.
 *
 * Request body (all optional): `{ projectName?: string }`.
 * Success: `201` with `{ project: Project }` (camelCase domain object).
 * Unauthenticated: `401` with the `ErrorResponse` shape (reference/api-contracts.md).
 */

/** Locked M1 reel defaults (master-plan): 60-second reel, 4 clips. */
const DEFAULT_REEL_LENGTH_SECONDS = 60;
const DEFAULT_CLIP_COUNT = 4;
const DEFAULT_PROJECT_NAME = "Untitled project";

/** Zod schema for the (optional) create-project body. Trims and bounds the name. */
const createProjectBodySchema = z.object({
  projectName: z.string().trim().min(1).max(120).optional(),
});

/**
 * Build the shared `ErrorResponse` JSON body (reference/api-contracts.md).
 */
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
    logger.warn("create_project_unauthenticated", {
      fix_suggestion: "Sign in via the magic link; the session cookie was missing or expired.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "unauthenticated",
        "You must be signed in to create a project.",
        "Sign in via the magic link, then retry.",
      ),
      { status: 401 },
    );
  }

  let parsedBody: z.infer<typeof createProjectBodySchema>;
  try {
    // Reason: an empty body is valid (all fields optional); guard the JSON parse so a
    // malformed payload returns a 400 rather than throwing.
    const rawBody = await request.json().catch(() => ({}));
    parsedBody = createProjectBodySchema.parse(rawBody);
  } catch (validationError) {
    logger.error("create_project_invalid_body", {
      ownerUserId: user.id,
      error_message: validationError instanceof Error ? validationError.message : "invalid body",
      fix_suggestion: "Send `{ projectName?: string }` with a 1–120 char name, or an empty body.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "invalid_request_body",
        "The project request body was invalid.",
        "Send `{ projectName?: string }` with a 1–120 char name, or an empty body.",
      ),
      { status: 400 },
    );
  }

  try {
    const project = await createProject(
      {
        ownerUserId: user.id,
        projectName: parsedBody.projectName ?? DEFAULT_PROJECT_NAME,
        reelLengthSeconds: DEFAULT_REEL_LENGTH_SECONDS,
        clipCount: DEFAULT_CLIP_COUNT,
      },
      supabaseClient,
    );

    logger.info("create_project_succeeded", {
      ownerUserId: user.id,
      projectId: project.projectId,
    });
    return NextResponse.json({ project }, { status: 201 });
  } catch (creationError) {
    logger.error("create_project_route_failed", {
      ownerUserId: user.id,
      error_message: creationError instanceof Error ? creationError.message : "unknown error",
      fix_suggestion: "Check RLS on `projects` and that migrations 0001+ are applied to this DB.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "create_project_failed",
        "Failed to create the project.",
        "Check the server logs and RLS on the `projects` table.",
      ),
      { status: 500 },
    );
  }
}
