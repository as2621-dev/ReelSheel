/**
 * Data-access layer for `frames`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). N keyframes per project, 1:1 with scenes; `batch_key` is the
 * deterministic slot key from `lib/pipeline-math.ts`. RLS applies via the cookie-bound
 * server client; errors surface loudly (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { FrameInsert, FrameRow, PipelineStatus } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `frames` row. */
export interface Frame {
  frameId: string;
  projectId: string;
  frameIndex: number;
  batchKey: string;
  imagePrompt: string;
  referenceIds: string[];
  status: PipelineStatus;
  imagePath: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields required to create a frame slot (status/prompt default at the DB). */
export interface CreateFrameInput {
  projectId: string;
  frameIndex: number;
  batchKey: string;
  imagePrompt?: string;
  referenceIds?: string[];
  status?: PipelineStatus;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToFrame(row: FrameRow): Frame {
  return {
    frameId: row.frame_id,
    projectId: row.project_id,
    frameIndex: row.frame_index,
    batchKey: row.batch_key,
    imagePrompt: row.image_prompt,
    referenceIds: row.reference_ids,
    status: row.status,
    imagePath: row.image_path,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Map a create-input to a DB insert payload. */
function mapInputToInsert(input: CreateFrameInput): FrameInsert {
  return {
    project_id: input.projectId,
    frame_index: input.frameIndex,
    batch_key: input.batchKey,
    image_prompt: input.imagePrompt,
    reference_ids: input.referenceIds,
    status: input.status,
  };
}

/**
 * Create all keyframe slots for a project in one insert.
 *
 * @param inputs One frame per slot (built from `buildFrames` in `lib/pipeline-math.ts`).
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createFrames(
  inputs: CreateFrameInput[],
  client?: SupabaseClient,
): Promise<Frame[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("frames").insert(inputs.map(mapInputToInsert)).select();

  if (error || !data) {
    logger.error("create_frames_failed", {
      total: inputs.length,
      error_message: error?.message ?? "no rows returned",
      fix_suggestion: "Check (project_id, frame_index) and (project_id, batch_key) uniqueness.",
    });
    throw new Error(`createFrames failed: ${error?.message ?? "no rows returned"}`);
  }

  return (data as FrameRow[]).map(mapRowToFrame);
}

/**
 * List a project's frames in slot order (frame_index ascending).
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listFramesByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<Frame[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("frames")
    .select()
    .eq("project_id", projectId)
    .order("frame_index", { ascending: true });

  if (error) {
    logger.error("list_frames_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listFramesByProject failed: ${error.message}`);
  }

  return (data as FrameRow[]).map(mapRowToFrame);
}

/**
 * Fetch a single frame by id, or `null` if not found / not visible under RLS.
 *
 * @param frameId The frame id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function getFrameById(
  frameId: string,
  client?: SupabaseClient,
): Promise<Frame | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("frames").select().eq("frame_id", frameId).maybeSingle();

  if (error) {
    logger.error("get_frame_by_id_failed", {
      frameId,
      error_message: error.message,
      fix_suggestion: "Verify the frame_id and that the caller owns the parent project (RLS).",
    });
    throw new Error(`getFrameById failed: ${error.message}`);
  }

  return data ? mapRowToFrame(data as FrameRow) : null;
}

/** Mutable frame fields — prompt/refs (user edits) and generation result (Trigger writes). */
export interface UpdateFrameInput {
  imagePrompt?: string;
  referenceIds?: string[];
  status?: PipelineStatus;
  imagePath?: string | null;
  errorMessage?: string | null;
}

/**
 * Patch a frame's prompt/refs or its generation result.
 *
 * @param frameId The frame id.
 * @param patch Partial fields to update.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function updateFrame(
  frameId: string,
  patch: UpdateFrameInput,
  client?: SupabaseClient,
): Promise<Frame> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("frames")
    .update({
      image_prompt: patch.imagePrompt,
      reference_ids: patch.referenceIds,
      status: patch.status,
      image_path: patch.imagePath,
      error_message: patch.errorMessage,
      updated_at: new Date().toISOString(),
    })
    .eq("frame_id", frameId)
    .select()
    .single();

  if (error || !data) {
    logger.error("update_frame_failed", {
      frameId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the frame exists and is owned by the caller (RLS).",
    });
    throw new Error(`updateFrame failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToFrame(data as FrameRow);
}

/**
 * Delete a single frame.
 *
 * @param frameId The frame id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteFrame(frameId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("frames").delete().eq("frame_id", frameId);

  if (error) {
    logger.error("delete_frame_failed", {
      frameId,
      error_message: error.message,
      fix_suggestion: "Confirm the frame exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteFrame failed: ${error.message}`);
  }
}
