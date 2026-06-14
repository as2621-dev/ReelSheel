/**
 * Data-access layer for `reference_assets`.
 *
 * Typed CRUD against `types/database.ts`, mapping snake_case ↔ camelCase at this boundary
 * (reference/conventions.md). Reference assets carry an explicit Nano Banana Pro role
 * (`reference_kind`) bound when authoring an image prompt. RLS applies via the cookie-bound
 * server client; errors surface loudly (Rule 12).
 */

import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ReferenceAssetInsert, ReferenceAssetRow, ReferenceKind } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/** camelCase domain representation of a `reference_assets` row. */
export interface ReferenceAsset {
  referenceId: string;
  projectId: string;
  referenceKind: ReferenceKind;
  assetName: string;
  imagePath: string;
  createdAt: string;
}

/** Fields required to register a reference asset. */
export interface CreateReferenceInput {
  projectId: string;
  referenceKind: ReferenceKind;
  assetName: string;
  imagePath: string;
}

/** Map a snake_case DB row to the camelCase domain type. */
function mapRowToReference(row: ReferenceAssetRow): ReferenceAsset {
  return {
    referenceId: row.reference_id,
    projectId: row.project_id,
    referenceKind: row.reference_kind,
    assetName: row.asset_name,
    imagePath: row.image_path,
    createdAt: row.created_at,
  };
}

/**
 * Register a reference asset (after its image is uploaded to Storage).
 *
 * @param input Project, role, name, and Storage path.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function createReference(
  input: CreateReferenceInput,
  client?: SupabaseClient,
): Promise<ReferenceAsset> {
  const supabase = client ?? (await createSupabaseServerClient());
  const insert: ReferenceAssetInsert = {
    project_id: input.projectId,
    reference_kind: input.referenceKind,
    asset_name: input.assetName,
    image_path: input.imagePath,
  };

  const { data, error } = await supabase.from("reference_assets").insert(insert).select().single();

  if (error || !data) {
    logger.error("create_reference_failed", {
      projectId: input.projectId,
      referenceKind: input.referenceKind,
      error_message: error?.message ?? "no row returned",
      fix_suggestion: "Confirm the project is owned by the caller and image_path is a valid Storage path.",
    });
    throw new Error(`createReference failed: ${error?.message ?? "no row returned"}`);
  }

  return mapRowToReference(data as ReferenceAssetRow);
}

/**
 * List a project's reference assets, newest first.
 *
 * @param projectId The project id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function listReferencesByProject(
  projectId: string,
  client?: SupabaseClient,
): Promise<ReferenceAsset[]> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase
    .from("reference_assets")
    .select()
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("list_references_failed", {
      projectId,
      error_message: error.message,
      fix_suggestion: "Verify the project_id and the caller's session/RLS access.",
    });
    throw new Error(`listReferencesByProject failed: ${error.message}`);
  }

  return (data as ReferenceAssetRow[]).map(mapRowToReference);
}

/**
 * Delete a single reference asset.
 *
 * @param referenceId The reference id.
 * @param client Optional Supabase client (defaults to the server client).
 */
export async function deleteReference(referenceId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { error } = await supabase.from("reference_assets").delete().eq("reference_id", referenceId);

  if (error) {
    logger.error("delete_reference_failed", {
      referenceId,
      error_message: error.message,
      fix_suggestion: "Confirm the reference exists and is owned by the caller (RLS).",
    });
    throw new Error(`deleteReference failed: ${error.message}`);
  }
}
