/**
 * Zod schemas that validate Claude Agent SDK outputs into `reference/api-contracts.md`
 * shapes before any of it is trusted (reference/conventions.md: validate external input
 * with Zod at the boundary).
 *
 * The model authors only the *judgment* fields of a scene — title and description. The
 * deterministic fields (`sceneIndex` 1..N, `sceneSpanLabel`) are computed in code in
 * `claude.ts` (CLAUDE.md Rule 5: code answers anything deterministic), then combined into
 * the `GeneratedScene` shape that Sub-phase 3 persists via `lib/data/scenes.ts`.
 */

import { z } from "zod";

/**
 * One scene exactly as the model returns it — the AI-authored judgment fields only.
 * `.trim().min(1)` makes empty/whitespace descriptions a validation failure (Rule 12:
 * fail loud rather than persist a blank slot).
 */
export const ModelSceneSchema = z
  .object({
    sceneTitle: z.string().trim().min(1, "sceneTitle must be non-empty"),
    sceneDescription: z.string().trim().min(1, "sceneDescription must be non-empty"),
  })
  .strict();

/** The raw `breakdownScenes` model envelope: `{ scenes: [...] }`. */
export const ModelSceneBreakdownSchema = z
  .object({
    scenes: z.array(ModelSceneSchema).min(1, "breakdown must contain at least one scene"),
  })
  .strict();

/** A single scene as returned by the model (pre-enrichment). */
export type ModelScene = z.infer<typeof ModelSceneSchema>;

/** The full model breakdown envelope (pre-enrichment). */
export type ModelSceneBreakdown = z.infer<typeof ModelSceneBreakdownSchema>;

/**
 * A scene enriched with the deterministic slot fields, ready to persist as a `Scene`
 * (the title/description/span the `scenes` table and `lib/data/scenes.ts` expect, minus
 * the DB-assigned `sceneId`/`projectId`/`createdAt`).
 */
export interface GeneratedScene {
  /** 1..clipCount — one scene per clip slot. */
  sceneIndex: number;
  /** AI-authored title, e.g. "Cold open". */
  sceneTitle: string;
  /** AI-authored visual brief for the keyframe + clip. */
  sceneDescription: string;
  /** Deterministic display label for the time span, e.g. "0–15s". */
  sceneSpanLabel: string;
}

/**
 * Build a `ModelSceneBreakdownSchema` that additionally enforces the **exact** scene
 * count. The 1:1:1 invariant (`scenes.length === clipCount`) is a hard product rule
 * (reference/api-contracts.md), so a model response with the wrong number of scenes must
 * throw rather than silently scaffold a mismatched pipeline.
 *
 * @param clipCount The required number of scenes (one per clip).
 * @returns A Zod schema whose `.parse` throws on any count other than `clipCount`.
 *
 * @example
 *   const schema = buildSceneBreakdownSchema(4);
 *   schema.parse({ scenes: [...] }); // throws unless exactly 4 scenes
 */
export function buildSceneBreakdownSchema(clipCount: number) {
  return z
    .object({
      scenes: z
        .array(ModelSceneSchema)
        .length(clipCount, `breakdown must contain exactly ${clipCount} scenes (one per clip)`),
    })
    .strict();
}
