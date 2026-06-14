import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { brainstormReply, type BrainstormMessage } from "@/lib/ai/claude";
import { createMessage, listMessagesByProject } from "@/lib/data/messages";
import { getProjectById } from "@/lib/data/projects";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * `/api/chat` — the brainstorm conversation endpoint for one project.
 *
 * - `GET  /api/chat?projectId=…` → the project's messages, oldest-first (reload on reopen).
 * - `POST /api/chat` `{ projectId, body }` → persists the user message, calls Claude's
 *   `brainstormReply` over the full conversation, persists the assistant reply, and returns
 *   the assistant message. Exactly two rows are written per successful POST.
 *
 * Every request resolves the session user server-side and RLS gates both the project lookup
 * and the message writes to that owner. Unauthenticated → `401` with the `ErrorResponse`
 * shape (reference/api-contracts.md). Input is Zod-validated at the boundary before any DB
 * call — no unvalidated value reaches Supabase or the model.
 */

/** Zod schema for the POST body: a project id (uuid) and a non-empty user message. */
const chatPostBodySchema = z.object({
  projectId: z.string().uuid(),
  body: z.string().trim().min(1).max(4000),
});

/** Zod schema for the GET query: a project id (uuid). */
const chatGetQuerySchema = z.object({
  projectId: z.string().uuid(),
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

/** The 401 `ErrorResponse` payload, shared by GET and POST. */
function unauthenticatedResponse(): NextResponse {
  logger.warn("chat_unauthenticated", {
    fix_suggestion: "Sign in via the magic link; the session cookie was missing or expired.",
  });
  return NextResponse.json(
    buildErrorResponse(
      "unauthenticated",
      "You must be signed in to use the chat.",
      "Sign in via the magic link, then retry.",
    ),
    { status: 401 },
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const supabaseClient = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabaseClient.auth.getUser();

  if (!user) {
    return unauthenticatedResponse();
  }

  const parsedQuery = chatGetQuerySchema.safeParse({
    projectId: request.nextUrl.searchParams.get("projectId"),
  });
  if (!parsedQuery.success) {
    logger.error("chat_get_invalid_query", {
      error_message: parsedQuery.error.message,
      fix_suggestion: "Pass `?projectId=<uuid>` of a project you own.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "invalid_request_query",
        "A valid `projectId` query param is required.",
        "Pass `?projectId=<uuid>` of a project you own.",
      ),
      { status: 400 },
    );
  }

  try {
    const messages = await listMessagesByProject(parsedQuery.data.projectId, supabaseClient);
    return NextResponse.json({ messages }, { status: 200 });
  } catch (loadError) {
    logger.error("chat_get_route_failed", {
      projectId: parsedQuery.data.projectId,
      error_message: loadError instanceof Error ? loadError.message : "unknown error",
      fix_suggestion: "Check RLS on `conversation_messages` and that the project exists.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "load_messages_failed",
        "Failed to load the conversation.",
        "Check the server logs and RLS on `conversation_messages`.",
      ),
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabaseClient = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabaseClient.auth.getUser();

  if (!user) {
    return unauthenticatedResponse();
  }

  let parsedBody: z.infer<typeof chatPostBodySchema>;
  try {
    const rawBody = await request.json();
    parsedBody = chatPostBodySchema.parse(rawBody);
  } catch (validationError) {
    logger.error("chat_post_invalid_body", {
      ownerUserId: user.id,
      error_message: validationError instanceof Error ? validationError.message : "invalid body",
      fix_suggestion: "Send `{ projectId: <uuid>, body: <1–4000 char string> }`.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "invalid_request_body",
        "The chat request body was invalid.",
        "Send `{ projectId: <uuid>, body: <1–4000 char string> }`.",
      ),
      { status: 400 },
    );
  }

  const { projectId, body } = parsedBody;

  // Reason: confirm the caller owns this project before writing/replying. RLS would block
  // a cross-owner insert anyway, but failing here returns a clean 404 instead of a 500.
  const project = await getProjectById(projectId, supabaseClient);
  if (!project) {
    logger.warn("chat_post_project_not_found", {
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
    // 1) Persist the user's message.
    await createMessage({ projectId, role: "user", body }, supabaseClient);

    // 2) Build the full conversation (now including the just-saved user turn) and ask Claude.
    const conversation = await listMessagesByProject(projectId, supabaseClient);
    const brainstormMessages: BrainstormMessage[] = conversation.map((message) => ({
      role: message.role,
      body: message.body,
    }));
    const assistantText = await brainstormReply(brainstormMessages);

    // 3) Persist the assistant reply.
    const assistantMessage = await createMessage(
      { projectId, role: "assistant", body: assistantText },
      supabaseClient,
    );

    logger.info("chat_post_succeeded", {
      ownerUserId: user.id,
      projectId,
      assistantMessageId: assistantMessage.messageId,
    });
    return NextResponse.json({ message: assistantMessage }, { status: 201 });
  } catch (chatError) {
    logger.error("chat_post_route_failed", {
      ownerUserId: user.id,
      projectId,
      error_message: chatError instanceof Error ? chatError.message : "unknown error",
      fix_suggestion: "Check Claude SDK auth (CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY) and RLS.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "chat_failed",
        "Failed to process the chat message.",
        "Check the server logs, the Claude SDK auth, and RLS on `conversation_messages`.",
      ),
      { status: 500 },
    );
  }
}
