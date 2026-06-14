/**
 * Data-access layer for `reels`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). The reel row tracks the final stitch render state and the
 * stored output. RLS applies via the cookie-bound server client; errors surface loudly
 * (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PipelineStatus, ReelCaptions, ReelInsert, ReelRow } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `reels` row. */
export interface Reel {
  reelId: string;
  projectId: string;
  status: PipelineStatus;
  videoPath: string | null;
  musicTrackPath: string | null;
  captions: ReelCaptions | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields to create a reel row (status defaults to `blank` at the DB). */
export interface CreateReelInput {
  projectId: string;
  status?: PipelineStatus;
  musicTrackPath?: string | null;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToReel(row: ReelRow): Reel {
  return {
    reelId: row.reel_id,
    projectId: row.project_id,
    status: row.status,
    videoPath: row.video_path,
    musicTrackPath: row.music_track_path,
    captions: row.captions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create a reel row for a project.
 *
 * @param input Project and optional initial status / music track.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createReel(input: CreateReelInput, client?: SupabaseClient): Promise<Reel> {
  const supabase = client ?? (await createSupabaseServerClient());
  const insert: ReelInsert = {
    project_id: input.projectId,
    status: input.status,
    music_track_path: input.musicTrackPath,
  };

  const { data, error } = await supabase.from("reels").insert(insert).select().single();

  if (error || !data) {
    logger.error("create_reel_failed", {
      projectId: input.projectId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the project exists and is owned by the caller (RLS).",
    });
    throw new Error(`createReel failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToReel(data as ReelRow);
}

/**
 * Fetch a single reel by id, or `null` if not found / not visible under RLS.
 *
 * @param reelId The reel id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function getReelById(reelId: string, client?: SupabaseClient): Promise<Reel | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("reels").select().eq("reel_id", reelId).maybeSingle();

  if (error) {
    logger.error("get_reel_by_id_failed", {
      reelId,
      error_message: error.message,
      fix_suggestion: "Verify the reel_id and that the caller owns the parent project (RLS).",
    });
    throw new Error(`getReelById failed: ${error.message}`);
  }

  return data ? mapRowToReel(data as ReelRow) : null;
}

/**
 * List a project's reels, newest first.
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listReelsByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<Reel[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("reels")
    .select()
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("list_reels_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listReelsByProject failed: ${error.message}`);
  }

  return (data as ReelRow[]).map(mapRowToReel);
}

/** Mutable reel fields — stitch render state and stored output. */
export interface UpdateReelInput {
  status?: PipelineStatus;
  videoPath?: string | null;
  musicTrackPath?: string | null;
  captions?: ReelCaptions | null;
}

/**
 * Patch a reel's render state / output.
 *
 * @param reelId The reel id.
 * @param patch Partial fields to update.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function updateReel(
  reelId: string,
  patch: UpdateReelInput,
  client?: SupabaseClient,
): Promise<Reel> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("reels")
    .update({
      status: patch.status,
      video_path: patch.videoPath,
      music_track_path: patch.musicTrackPath,
      captions: patch.captions,
      updated_at: new Date().toISOString(),
    })
    .eq("reel_id", reelId)
    .select()
    .single();

  if (error || !data) {
    logger.error("update_reel_failed", {
      reelId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the reel exists and is owned by the caller (RLS).",
    });
    throw new Error(`updateReel failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToReel(data as ReelRow);
}

/**
 * Delete a single reel.
 *
 * @param reelId The reel id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteReel(reelId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("reels").delete().eq("reel_id", reelId);

  if (error) {
    logger.error("delete_reel_failed", {
      reelId,
      error_message: error.message,
      fix_suggestion: "Confirm the reel exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteReel failed: ${error.message}`);
  }
}
