/**
 * Data-access layer for `conversation_messages`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). Chat is plain text (no status bars). RLS applies via the
 * cookie-bound server client; errors surface loudly (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ConversationMessageInsert, ConversationMessageRow, ConversationRole } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `conversation_messages` row. */
export interface ConversationMessage {
  messageId: string;
  projectId: string;
  role: ConversationRole;
  body: string;
  createdAt: string;
}

/** Fields required to append a chat message. */
export interface CreateMessageInput {
  projectId: string;
  role: ConversationRole;
  body: string;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToMessage(row: ConversationMessageRow): ConversationMessage {
  return {
    messageId: row.message_id,
    projectId: row.project_id,
    role: row.role,
    body: row.body,
    createdAt: row.created_at,
  };
}

/**
 * Append a chat message to a project's conversation.
 *
 * @param input Project, author role, and message body.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createMessage(
  input: CreateMessageInput,
  client?: SupabaseClient,
): Promise<ConversationMessage> {
  const supabase = client ?? (await createSupabaseServerClient());
  const insert: ConversationMessageInsert = {
    project_id: input.projectId,
    role: input.role,
    body: input.body,
  };

  const { data, error } = await supabase
    .from("conversation_messages")
    .insert(insert)
    .select()
    .single();

  if (error || !data) {
    logger.error("create_message_failed", {
      projectId: input.projectId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the project exists and is owned by the caller (RLS).",
    });
    throw new Error(`createMessage failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToMessage(data as ConversationMessageRow);
}

/**
 * List a project's messages in chronological order (oldest first).
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listMessagesByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<ConversationMessage[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("conversation_messages")
    .select()
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (error) {
    logger.error("list_messages_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listMessagesByProject failed: ${error.message}`);
  }

  return (data as ConversationMessageRow[]).map(mapRowToMessage);
}

/**
 * Delete a single message.
 *
 * @param messageId The message id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteMessage(messageId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase
    .from("conversation_messages")
    .delete()
    .eq("message_id", messageId);

  if (error) {
    logger.error("delete_message_failed", {
      messageId,
      error_message: error.message,
      fix_suggestion: "Confirm the message exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteMessage failed: ${error.message}`);
  }
}
