/**
 * Data-access layer for `clips`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). N clips per project, 1:1 with frames; `source_frame_index =
 * clip_index` (each clip animates its own keyframe — built by `lib/pipeline-math.ts`). RLS
 * applies via the cookie-bound server client; errors surface loudly (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ClipInsert, ClipRow, PipelineStatus } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `clips` row. */
export interface Clip {
  clipId: string;
  projectId: string;
  clipIndex: number;
  sourceFrameIndex: number;
  endFrameIndex: number | null;
  videoPrompt: string;
  motion: string;
  durationSeconds: number;
  trimInSeconds: number;
  trimOutSeconds: number;
  audioRef: string | null;
  keeper: boolean;
  attempts: number;
  status: PipelineStatus;
  videoPath: string | null;
  falRequestId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields required to create a clip slot (most generation fields default at the DB). */
export interface CreateClipInput {
  projectId: string;
  clipIndex: number;
  sourceFrameIndex: number;
  endFrameIndex?: number | null;
  videoPrompt?: string;
  motion?: string;
  durationSeconds?: number;
  trimInSeconds?: number;
  trimOutSeconds?: number;
  status?: PipelineStatus;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToClip(row: ClipRow): Clip {
  return {
    clipId: row.clip_id,
    projectId: row.project_id,
    clipIndex: row.clip_index,
    sourceFrameIndex: row.source_frame_index,
    endFrameIndex: row.end_frame_index,
    videoPrompt: row.video_prompt,
    motion: row.motion,
    durationSeconds: row.duration_seconds,
    trimInSeconds: row.trim_in_seconds,
    trimOutSeconds: row.trim_out_seconds,
    audioRef: row.audio_ref,
    keeper: row.keeper,
    attempts: row.attempts,
    status: row.status,
    videoPath: row.video_path,
    falRequestId: row.fal_request_id,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Map a create-input to a DB insert payload. */
function mapInputToInsert(input: CreateClipInput): ClipInsert {
  return {
    project_id: input.projectId,
    clip_index: input.clipIndex,
    source_frame_index: input.sourceFrameIndex,
    end_frame_index: input.endFrameIndex,
    video_prompt: input.videoPrompt,
    motion: input.motion,
    duration_seconds: input.durationSeconds,
    trim_in_seconds: input.trimInSeconds,
    trim_out_seconds: input.trimOutSeconds,
    status: input.status,
  };
}

/**
 * Create all clip slots for a project in one insert.
 *
 * @param inputs One clip per slot (built from `buildClips` in `lib/pipeline-math.ts`).
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createClips(
  inputs: CreateClipInput[],
  client?: SupabaseClient,
): Promise<Clip[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("clips").insert(inputs.map(mapInputToInsert)).select();

  if (error || !data) {
    logger.error("create_clips_failed", {
      total: inputs.length,
      error_message: error?.message ?? "no rows returned",
      fix_suggestion: "Check that source_frame_index === clip_index and clip_index is unique per project.",
    });
    throw new Error(`createClips failed: ${error?.message ?? "no rows returned"}`);
  }

  return (data as ClipRow[]).map(mapRowToClip);
}

/**
 * List a project's clips in slot order (clip_index ascending).
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listClipsByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<Clip[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("clips")
    .select()
    .eq("project_id", projectId)
    .order("clip_index", { ascending: true });

  if (error) {
    logger.error("list_clips_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listClipsByProject failed: ${error.message}`);
  }

  return (data as ClipRow[]).map(mapRowToClip);
}

/**
 * Fetch a single clip by id, or `null` if not found / not visible under RLS.
 *
 * @param clipId The clip id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function getClipById(clipId: string, client?: SupabaseClient): Promise<Clip | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("clips").select().eq("clip_id", clipId).maybeSingle();

  if (error) {
    logger.error("get_clip_by_id_failed", {
      clipId,
      error_message: error.message,
      fix_suggestion: "Verify the clip_id and that the caller owns the parent project (RLS).",
    });
    throw new Error(`getClipById failed: ${error.message}`);
  }

  return data ? mapRowToClip(data as ClipRow) : null;
}

/**
 * Mutable clip fields — prompt/motion/trim (user edits) and generation result
 * (Trigger/fal writes). `source_frame_index` is intentionally not patchable: the
 * 1:1 slot identity is fixed by `lib/pipeline-math.ts`, never edited ad hoc.
 */
export interface UpdateClipInput {
  endFrameIndex?: number | null;
  videoPrompt?: string;
  motion?: string;
  durationSeconds?: number;
  trimInSeconds?: number;
  trimOutSeconds?: number;
  audioRef?: string | null;
  keeper?: boolean;
  attempts?: number;
  status?: PipelineStatus;
  videoPath?: string | null;
  falRequestId?: string | null;
  errorMessage?: string | null;
}

/**
 * Patch a clip's editable content or its generation result.
 *
 * @param clipId The clip id.
 * @param patch Partial fields to update.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function updateClip(
  clipId: string,
  patch: UpdateClipInput,
  client?: SupabaseClient,
): Promise<Clip> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("clips")
    .update({
      end_frame_index: patch.endFrameIndex,
      video_prompt: patch.videoPrompt,
      motion: patch.motion,
      duration_seconds: patch.durationSeconds,
      trim_in_seconds: patch.trimInSeconds,
      trim_out_seconds: patch.trimOutSeconds,
      audio_ref: patch.audioRef,
      keeper: patch.keeper,
      attempts: patch.attempts,
      status: patch.status,
      video_path: patch.videoPath,
      fal_request_id: patch.falRequestId,
      error_message: patch.errorMessage,
      updated_at: new Date().toISOString(),
    })
    .eq("clip_id", clipId)
    .select()
    .single();

  if (error || !data) {
    logger.error("update_clip_failed", {
      clipId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the clip exists and is owned by the caller (RLS).",
    });
    throw new Error(`updateClip failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToClip(data as ClipRow);
}

/**
 * Delete a single clip.
 *
 * @param clipId The clip id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteClip(clipId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("clips").delete().eq("clip_id", clipId);

  if (error) {
    logger.error("delete_clip_failed", {
      clipId,
      error_message: error.message,
      fix_suggestion: "Confirm the clip exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteClip failed: ${error.message}`);
  }
}
