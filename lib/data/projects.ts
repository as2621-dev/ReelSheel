/**
 * Data-access layer for `projects`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case DB columns ↔ camelCase TS at
 * this boundary (reference/conventions.md). No business logic beyond CRUD — pipeline
 * scaffolding (frames/clips) lives in `lib/pipeline-math.ts` and is wired by Phase 4.
 *
 * All calls use the cookie-bound server Supabase client (RLS applies). Errors surface
 * loudly (Rule 12) with a structured log carrying `fix_suggestion`.
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ProjectInsert, ProjectRow } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Locked pipeline defaults, surfaced as a nested camelCase object on the domain type. */
export interface PipelineDefaults {
  aspectRatio: string;
  imageResolution: string;
  videoResolution: string;
  videoDurationSeconds: number;
  videoTier: string;
  generateAudio: boolean;
}

/** camelCase domain representation of a `projects` row. */
export interface Project {
  projectId: string;
  ownerUserId: string;
  projectName: string;
  reelLengthSeconds: number;
  clipCount: number;
  defaults: PipelineDefaults;
  audioTrackPath: string | null;
  geminiBatchName: string | null;
  costImagesUsd: number;
  costClipsUsd: number;
  costRenderUsd: number;
  createdAt: string;
  updatedAt: string;
}

/** Fields a caller may supply when creating a project (defaults filled by the DB). */
export interface CreateProjectInput {
  ownerUserId: string;
  projectName: string;
  reelLengthSeconds?: number;
  clipCount?: number;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToProject(row: ProjectRow): Project {
  return {
    projectId: row.project_id,
    ownerUserId: row.owner_user_id,
    projectName: row.project_name,
    reelLengthSeconds: row.reel_length_seconds,
    clipCount: row.clip_count,
    defaults: {
      aspectRatio: row.aspect_ratio,
      imageResolution: row.image_resolution,
      videoResolution: row.video_resolution,
      videoDurationSeconds: row.video_duration_seconds,
      videoTier: row.video_tier,
      generateAudio: row.generate_audio,
    },
    audioTrackPath: row.audio_track_path,
    geminiBatchName: row.gemini_batch_name,
    costImagesUsd: row.cost_images_usd,
    costClipsUsd: row.cost_clips_usd,
    costRenderUsd: row.cost_render_usd,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create a project row.
 *
 * @param input Owner, name, and optional reel/clip overrides.
 * @param client Optional Supabase client (defaults to the server client); injectable for tests/scripts.
 * @returns The created project as a camelCase domain object.
 */
export async function createProject(
  input: CreateProjectInput,
  client?: SupabaseClient,
): Promise<Project> {
  const supabase = client ?? (await createSupabaseServerClient());
  const insert: ProjectInsert = {
    owner_user_id: input.ownerUserId,
    project_name: input.projectName,
    reel_length_seconds: input.reelLengthSeconds,
    clip_count: input.clipCount,
  };

  const { data, error } = await supabase.from("projects").insert(insert).select().single();

  if (error || !data) {
    logger.error("create_project_failed", {
      ownerUserId: input.ownerUserId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Check RLS/owner_user_id and that the projects table exists in this DB.",
    });
    throw new Error(`createProject failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToProject(data as ProjectRow);
}

/**
 * Fetch a single project by id, or `null` if not found / not visible under RLS.
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function getProjectById(
  projectId: string,
  client?: SupabaseClient,
): Promise<Project | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("projects")
    .select()
    .eq("project_id", projectId)
    .maybeSingle();

  if (error) {
    logger.error("get_project_by_id_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and that the caller owns this project (RLS).",
    });
    throw new Error(`getProjectById failed: ${error.message}`);
  }

  return data ? mapRowToProject(data as ProjectRow) : null;
}

/**
 * List the signed-in owner's projects, newest first.
 *
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listProjects(client?: SupabaseClient): Promise<Project[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("projects")
    .select()
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("list_projects_failed", {
      error_message: error.message,
      fix_suggestion: "Check the session/RLS — an unauthenticated caller sees no rows.",
    });
    throw new Error(`listProjects failed: ${error.message}`);
  }

  return (data as ProjectRow[]).map(mapRowToProject);
}

/** Mutable project fields a caller may patch (excludes ids and timestamps). */
export interface UpdateProjectInput {
  projectName?: string;
  reelLengthSeconds?: number;
  clipCount?: number;
  audioTrackPath?: string | null;
  geminiBatchName?: string | null;
  costImagesUsd?: number;
  costClipsUsd?: number;
  costRenderUsd?: number;
}

/**
 * Patch a project row and return the updated domain object.
 *
 * @param projectId The project id.
 * @param patch Partial fields to update.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function updateProject(
  projectId: string,
  patch: UpdateProjectInput,
  client?: SupabaseClient,
): Promise<Project> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("projects")
    .update({
      project_name: patch.projectName,
      reel_length_seconds: patch.reelLengthSeconds,
      clip_count: patch.clipCount,
      audio_track_path: patch.audioTrackPath,
      gemini_batch_name: patch.geminiBatchName,
      cost_images_usd: patch.costImagesUsd,
      cost_clips_usd: patch.costClipsUsd,
      cost_render_usd: patch.costRenderUsd,
      updated_at: new Date().toISOString(),
    })
    .eq("project_id", projectId)
    .select()
    .single();

  if (error || !data) {
    logger.error("update_project_failed", {
      projectId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the project exists and is owned by the caller (RLS).",
    });
    throw new Error(`updateProject failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToProject(data as ProjectRow);
}

/**
 * Delete a project row (cascades to children via FK on delete cascade).
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteProject(projectId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("projects").delete().eq("project_id", projectId);

  if (error) {
    logger.error("delete_project_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Confirm the project exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteProject failed: ${error.message}`);
  }
}
