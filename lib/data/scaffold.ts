/**
 * Pipeline scaffold — materialise the `N` blank frame + `N` blank clip skeleton.
 *
 * After the Generate route persists the project's `N` scenes (Phase 4 SP3), this builds the
 * matching 1:1:1 pipeline rows from `lib/pipeline-math.ts` (the canonical slot arithmetic —
 * never inlined; reference/conventions.md) and inserts exactly `N` `frames` and `N` `clips`,
 * all status `blank`. `frame_index`/`clip_index` run `1..N`; `batch_key` is `kf_01..kf_0N`;
 * each clip's `source_frame_index === clip_index` (every clip animates its own keyframe).
 *
 * **Replace-not-duplicate:** on re-generate the project's existing frames/clips are cleared
 * first (project-scoped, RLS-bound) so the skeleton never accumulates stale slots. At M1 the
 * rows are always `blank` (no media generated yet), so the delete loses nothing.
 *
 * The 1:1:1 + slot-identity invariants are asserted (`assertPipelineInvariants`) **before**
 * any insert, so a broken mapping fails loudly (Rule 12) instead of writing a mis-mapped
 * skeleton to the DB.
 */

import { createClips, type Clip } from "@/lib/data/clips";
import { createFrames, type Frame } from "@/lib/data/frames";
import { logger } from "@/lib/logger";
import { assertPipelineInvariants, buildClips, buildFrames } from "@/lib/pipeline-math";
import type { SupabaseClient } from "@supabase/supabase-js";

/** The frame + clip skeleton created (or replaced) for a project. */
export interface ScaffoldResult {
  frames: Frame[];
  clips: Clip[];
}

/**
 * Clear a project's existing frames + clips (project-scoped, RLS-bound).
 *
 * Used to make re-generation replace, not duplicate. Both deletes are filtered by
 * `project_id` and gated by RLS via the caller's cookie-bound client, so they can only ever
 * touch the signed-in owner's own rows. Errors surface loudly (Rule 12).
 *
 * @param projectId The project whose pipeline rows to clear.
 * @param supabaseClient The cookie-bound (RLS) Supabase client from the route.
 */
async function clearProjectPipeline(projectId: string, supabaseClient: SupabaseClient): Promise<void> {
  const { error: clipsError } = await supabaseClient.from("clips").delete().eq("project_id", projectId);
  if (clipsError) {
    logger.error("scaffold_clear_clips_failed", {
      projectId,
      error_message: clipsError.message,
      fix_suggestion: "Confirm the project is owned by the caller (RLS) and `clips` delete policy allows it.",
    });
    throw new Error(`clearProjectPipeline (clips) failed: ${clipsError.message}`);
  }

  const { error: framesError } = await supabaseClient.from("frames").delete().eq("project_id", projectId);
  if (framesError) {
    logger.error("scaffold_clear_frames_failed", {
      projectId,
      error_message: framesError.message,
      fix_suggestion: "Confirm the project is owned by the caller (RLS) and `frames` delete policy allows it.",
    });
    throw new Error(`clearProjectPipeline (frames) failed: ${framesError.message}`);
  }
}

/**
 * Scaffold the `N` blank frame + `N` blank clip rows for a freshly-generated project.
 *
 * Replaces any existing skeleton (re-generate safe), then inserts exactly `clipCount` of each
 * in slot order. Both the frame and clip descriptors come from `pipeline-math` and are checked
 * against the 1:1:1 invariants before insertion.
 *
 * @param projectId The project to scaffold (must be owned by the signed-in caller).
 * @param clipCount Number of slots (2..6) — one scene/frame/clip each.
 * @param reelSec Total reel length in seconds (10..60); per-clip duration = `reelSec / clipCount`.
 * @param supabaseClient The cookie-bound (RLS) Supabase client from the Generate route.
 * @returns The persisted frame + clip rows (camelCase domain types), in slot order.
 *
 * @example
 *   const { frames, clips } = await scaffoldPipeline(projectId, 4, 60, supabaseClient);
 *   // frames: 4 rows, frame_index 1..4, batch_key kf_01..kf_04, status "blank"
 *   // clips:  4 rows, source_frame_index === clip_index, durationSeconds 15, status "blank"
 */
export async function scaffoldPipeline(
  projectId: string,
  clipCount: number,
  reelSec: number,
  supabaseClient: SupabaseClient,
): Promise<ScaffoldResult> {
  logger.info("scaffold_pipeline_started", { projectId, clipCount, reelSec });

  // 1) Build the deterministic slot descriptors and assert the 1:1:1 mapping BEFORE any write,
  //    so a broken skeleton fails loudly rather than being persisted (Rule 12).
  const frameDescriptors = buildFrames(clipCount);
  const clipDescriptors = buildClips(clipCount, reelSec);
  assertPipelineInvariants(frameDescriptors, clipDescriptors, clipCount);

  // 2) Replace-not-duplicate: clear any existing skeleton (project-scoped, RLS-bound) first.
  await clearProjectPipeline(projectId, supabaseClient);

  // 3) Insert the new N frames + N clips (one batch insert each), reusing the Phase 2
  //    data-access helpers with the same cookie-bound client (no service-role in the route).
  //
  // Reason: several columns are `not null default …` in the schema (`frames.image_prompt`,
  // `frames.reference_ids '{}'`, `clips.video_prompt`, `clips.motion`). supabase-js fills any key
  // present-but-`undefined` with `null` to keep a uniform column set across a batch insert, which
  // would violate those not-null constraints — so the blank scaffold passes explicit empties
  // (matching the DB defaults) rather than omitting them.
  const frames = await createFrames(
    frameDescriptors.map((descriptor) => ({
      projectId,
      frameIndex: descriptor.frameIndex,
      batchKey: descriptor.batchKey,
      imagePrompt: "",
      referenceIds: [],
      status: descriptor.status,
    })),
    supabaseClient,
  );

  const clips = await createClips(
    clipDescriptors.map((descriptor) => ({
      projectId,
      clipIndex: descriptor.clipIndex,
      sourceFrameIndex: descriptor.sourceFrameIndex,
      endFrameIndex: descriptor.endFrameIndex,
      videoPrompt: "",
      motion: "",
      durationSeconds: descriptor.durationSeconds,
      trimInSeconds: descriptor.trimInSeconds,
      trimOutSeconds: descriptor.trimOutSeconds,
      status: descriptor.status,
    })),
    supabaseClient,
  );

  logger.info("scaffold_pipeline_succeeded", {
    projectId,
    clipCount,
    frameCount: frames.length,
    clipCount_persisted: clips.length,
  });

  return { frames, clips };
}
