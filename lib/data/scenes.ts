/**
 * Data-access layer for `scenes`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). One scene per slot (`scene_index` 1..clip_count). RLS applies
 * via the cookie-bound server client; errors surface loudly (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SceneInsert, SceneRow } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `scenes` row. */
export interface Scene {
  sceneId: string;
  projectId: string;
  sceneIndex: number;
  sceneTitle: string;
  sceneDescription: string;
  sceneSpanLabel: string;
  createdAt: string;
}

/** Fields required to create a scene slot. */
export interface CreateSceneInput {
  projectId: string;
  sceneIndex: number;
  sceneTitle: string;
  sceneDescription: string;
  sceneSpanLabel: string;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToScene(row: SceneRow): Scene {
  return {
    sceneId: row.scene_id,
    projectId: row.project_id,
    sceneIndex: row.scene_index,
    sceneTitle: row.scene_title,
    sceneDescription: row.scene_description,
    sceneSpanLabel: row.scene_span_label,
    createdAt: row.created_at,
  };
}

/** Map a create-input to a DB insert payload. */
function mapInputToInsert(input: CreateSceneInput): SceneInsert {
  return {
    project_id: input.projectId,
    scene_index: input.sceneIndex,
    scene_title: input.sceneTitle,
    scene_description: input.sceneDescription,
    scene_span_label: input.sceneSpanLabel,
  };
}

/**
 * Create a single scene slot.
 *
 * @param input The scene fields.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createScene(
  input: CreateSceneInput,
  client?: SupabaseClient,
): Promise<Scene> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("scenes").insert(mapInputToInsert(input)).select().single();

  if (error || !data) {
    logger.error("create_scene_failed", {
      projectId: input.projectId,
      sceneIndex: input.sceneIndex,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Check the project ownership and that scene_index is in 1..clip_count.",
    });
    throw new Error(`createScene failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToScene(data as SceneRow);
}

/**
 * Create all scene slots for a project in one insert.
 *
 * @param inputs One scene per slot (caller builds these in slot order).
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createScenes(
  inputs: CreateSceneInput[],
  client?: SupabaseClient,
): Promise<Scene[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.from("scenes").insert(inputs.map(mapInputToInsert)).select();

  if (error || !data) {
    logger.error("create_scenes_failed", {
      total: inputs.length,
      error_message: error?.message ?? "no rows returned",
      fix_suggestion: "Check project ownership and that scene_index values are unique per project.",
    });
    throw new Error(`createScenes failed: ${error?.message ?? "no rows returned"}`);
  }

  return (data as SceneRow[]).map(mapRowToScene);
}

/**
 * List a project's scenes in slot order (scene_index ascending).
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listScenesByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<Scene[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("scenes")
    .select()
    .eq("project_id", projectId)
    .order("scene_index", { ascending: true });

  if (error) {
    logger.error("list_scenes_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listScenesByProject failed: ${error.message}`);
  }

  return (data as SceneRow[]).map(mapRowToScene);
}

/**
 * Delete every scene for a project (project-scoped).
 *
 * Used by the Generate route to make re-generation **replace, not duplicate**: all of a
 * project's existing scenes are cleared before the new `N` are inserted. Scoped by
 * `project_id` and gated by RLS via the cookie-bound client, so it can only ever touch the
 * caller's own project.
 *
 * @param projectId The project whose scenes to clear.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteScenesByProject(projectId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("scenes").delete().eq("project_id", projectId);

  if (error) {
    logger.error("delete_scenes_by_project_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Confirm the project exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteScenesByProject failed: ${error.message}`);
  }
}

/** Mutable scene fields (the AI-authored / user-edited content). */
export interface UpdateSceneInput {
  sceneTitle?: string;
  sceneDescription?: string;
  sceneSpanLabel?: string;
}

/**
 * Patch a scene's editable content.
 *
 * @param sceneId The scene id.
 * @param patch Partial fields to update.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function updateScene(
  sceneId: string,
  patch: UpdateSceneInput,
  client?: SupabaseClient,
): Promise<Scene> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("scenes")
    .update({
      scene_title: patch.sceneTitle,
      scene_description: patch.sceneDescription,
      scene_span_label: patch.sceneSpanLabel,
    })
    .eq("scene_id", sceneId)
    .select()
    .single();

  if (error || !data) {
    logger.error("update_scene_failed", {
      sceneId,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the scene exists and is owned by the caller (RLS).",
    });
    throw new Error(`updateScene failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToScene(data as SceneRow);
}

/**
 * Delete a single scene.
 *
 * @param sceneId The scene id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteScene(sceneId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("scenes").delete().eq("scene_id", sceneId);

  if (error) {
    logger.error("delete_scene_failed", {
      sceneId,
      error_message: error.message,
      fix_suggestion: "Confirm the scene exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteScene failed: ${error.message}`);
  }
}
