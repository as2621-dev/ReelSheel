import { type NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { brainstormReply, type BrainstormMessage } from "@/lib/ai/claude";
import { studioSnapshotSchema } from "@/lib/ai/schemas";
import { brainstormReplyWithTools, type PipelineToolResult } from "@/lib/ai/tools";
import { createMessage, listMessagesByProject } from "@/lib/data/messages";
import { getProjectById, type Project } from "@/lib/data/projects";
import { logger } from "@/lib/logger";
import type { StudioSnapshot } from "@/lib/studio/snapshot";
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

/**
 * Zod schema for the POST body: a project id (uuid), a non-empty user message, and an
 * **optional** live Studio snapshot (Phase 5 SP3).
 *
 * The snapshot is **advisory context only** — the same view the right panel renders from,
 * serialized client-side (phase Design invariant). It is NOT an authorization source: the
 * route additionally enforces `snapshot.activeProjectId === projectId` (mismatch → 400) and
 * RLS remains the gate for every read/write. Three boundary cases (per the phase DoD):
 *   - snapshot **omitted/undefined** → graceful degrade to the plain `brainstormReply`.
 *   - snapshot **present but malformed** (fails `studioSnapshotSchema`) → 400 ErrorResponse.
 *   - snapshot present + valid but **projectId mismatch** → 400 ErrorResponse.
 */
const chatPostBodySchema = z.object({
  projectId: z.string().uuid(),
  body: z.string().trim().min(1).max(4000),
  // Reason: `.optional()` (not `.nullable()`) so an omitted snapshot is the graceful-degrade
  // path; a present-but-malformed snapshot fails this schema and is rejected with 400 below.
  snapshot: studioSnapshotSchema.optional(),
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

/**
 * The reply a POST produces: the assistant text plus any pipeline tool outcomes applied this
 * turn (Phase 5 SP4). `toolResults` is **additive** to SP3 — the plain (no-snapshot) path
 * returns an empty array, so the response shape never loses the assistant message.
 */
interface ChatReply {
  assistantText: string;
  toolResults: PipelineToolResult[];
}

/**
 * Pick the reply path for a POST: screen-aware **with action tools** when a snapshot is present
 * (Phase 5 SP4 — the agent can both see and do), plain (empty-context, no tools) otherwise
 * (SP3 graceful degrade).
 *
 * Extracted so the dispatch is a single, unit-testable seam. The snapshot reaching this point
 * has already passed `studioSnapshotSchema` AND the `activeProjectId === projectId`
 * trust-boundary check in the POST handler. The tool execution context uses the
 * **server-trusted** `clipCount` from the owned `project` row (NOT the advisory snapshot) and
 * the **same cookie-bound, RLS-scoped `supabaseClient`** — so a tool can only ever touch the
 * caller's own project, and bounds are validated server-side regardless of what the model sent.
 *
 * @param messages The full conversation (oldest-first) including the just-saved user turn.
 * @param snapshot The validated, project-matched live Studio snapshot, or `undefined`.
 * @param project The owned project row (server-trusted config; ownership already checked).
 * @param supabaseClient The cookie-bound, RLS-scoped server client to execute tool writes with.
 * @returns The assistant's reply text plus any applied tool results.
 */
async function replyForRequest(
  messages: BrainstormMessage[],
  snapshot: StudioSnapshot | undefined,
  project: Project,
  supabaseClient: SupabaseClient,
): Promise<ChatReply> {
  if (snapshot) {
    const reply = await brainstormReplyWithTools(messages, snapshot, {
      projectId: project.projectId,
      clipCount: project.clipCount,
      supabaseClient,
    });
    return { assistantText: reply.assistantText, toolResults: reply.toolResults };
  }
  const assistantText = await brainstormReply(messages);
  return { assistantText, toolResults: [] };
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

  const { projectId, body, snapshot } = parsedBody;

  // Trust boundary (Phase 5 SP3): the snapshot is client-supplied advisory context, never an
  // authorization source. If present, its `activeProjectId` MUST match the request `projectId`
  // — a mismatch means the client sent a snapshot for a different screen than the project it's
  // chatting in, so reject loudly (Rule 12) rather than ground the reply in the wrong reel.
  // RLS still gates every read/write below regardless; this is an integrity check, not auth.
  if (snapshot && snapshot.activeProjectId !== projectId) {
    logger.warn("chat_post_snapshot_project_mismatch", {
      ownerUserId: user.id,
      projectId,
      snapshotProjectId: snapshot.activeProjectId,
      fix_suggestion: "Build the snapshot from the same active project you POST `projectId` for.",
    });
    return NextResponse.json(
      buildErrorResponse(
        "snapshot_project_mismatch",
        "The snapshot's project does not match the request project.",
        "Send a snapshot whose `activeProjectId` equals the request `projectId`.",
      ),
      { status: 400 },
    );
  }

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

    // Reason: when a valid, project-matched snapshot is present, ground the reply in the live
    // screen AND let the agent act on it via the bounded, RLS-scoped pipeline tools (Phase 5
    // SP4); otherwise degrade gracefully to the plain empty-context reply (SP3 DoD: "a request
    // with no snapshot still succeeds"). `project` carries the server-trusted clipCount bound.
    const { assistantText, toolResults } = await replyForRequest(
      brainstormMessages,
      snapshot,
      project,
      supabaseClient,
    );

    // 3) Persist the assistant reply.
    const assistantMessage = await createMessage(
      { projectId, role: "assistant", body: assistantText },
      supabaseClient,
    );

    logger.info("chat_post_succeeded", {
      ownerUserId: user.id,
      projectId,
      assistantMessageId: assistantMessage.messageId,
      toolCallCount: toolResults.length,
    });
    // Reason: `toolResults` is ADDITIVE to SP3's `{ message }` — the client uses it to apply a
    // `select_slot` instruction and to surface what changed; write tools also push live via the
    // Phase 4 Realtime hook (`useProjectPipeline`), so no reload is needed. SP3 clients that
    // ignore the new field keep working unchanged.
    return NextResponse.json({ message: assistantMessage, toolResults }, { status: 201 });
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
