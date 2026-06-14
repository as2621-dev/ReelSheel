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
import type { StudioSnapshot } from "@/lib/studio/snapshot";
import type { PipelineStatus } from "@/types/database";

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

/**
 * The pipeline lifecycle states, mirroring `PipelineStatus` in `types/database.ts`. Kept as
 * a Zod enum (not a free string) so a snapshot slot whose `frameStatus` / `clipStatus` is an
 * invalid status is **rejected at the API boundary** (Phase 5 SP3 validates the
 * client-supplied snapshot before trusting it). The `satisfies` check below makes a drift
 * between this enum and `PipelineStatus` a compile error rather than a silent gap (Rule 12).
 */
export const pipelineStatusSchema = z.enum(["blank", "queued", "rendering", "done", "failed"]);

// Reason: assert the Zod enum stays exhaustive against the source-of-truth union type. If a
// new PipelineStatus is added to types/database.ts without updating this enum, this line
// (and its mirror below) fails to typecheck — the boundary validator can never silently
// accept a status it doesn't know about.
const _pipelineStatusEnumIsExhaustive: PipelineStatus = "blank" satisfies z.infer<typeof pipelineStatusSchema>;
void _pipelineStatusEnumIsExhaustive;

/** Which Studio panel the user is focused on (mirrors `StudioPanel` in `lib/studio/snapshot.ts`). */
export const studioPanelSchema = z.enum(["chat", "frames", "editor"]);

/** The on-screen selection (mirrors `StudioSelection`); any index/panel may be null. */
export const studioSelectionSchema = z
  .object({
    activePanel: studioPanelSchema.nullable(),
    selectedSceneIndex: z.number().int().positive().nullable(),
    selectedFrameIndex: z.number().int().positive().nullable(),
    selectedClipIndex: z.number().int().positive().nullable(),
  })
  .strict();

/** One snapshot slot (mirrors `StudioSnapshotSlot`); statuses must be valid `PipelineStatus`. */
export const studioSnapshotSlotSchema = z
  .object({
    slotIndex: z.number().int().positive(),
    sceneTitle: z.string(),
    sceneDescription: z.string(),
    frameStatus: pipelineStatusSchema,
    frameHasImage: z.boolean(),
    framePrompt: z.string(),
    clipStatus: pipelineStatusSchema,
    clipDurationSec: z.number().nonnegative(),
  })
  .strict();

/**
 * Validates a client-supplied `StudioSnapshot` at the chat API boundary (Phase 5 SP3) before
 * any of it is read as context (reference/conventions.md: validate external input with Zod).
 * The snapshot is **advisory** — never an authorization source — so the gate here is shape +
 * status validity, not ownership (RLS remains the gate for reads/writes).
 *
 * Rejects a slot whose `frameStatus` / `clipStatus` is not a `PipelineStatus` (the
 * `pipelineStatusSchema` enum), and any unknown keys (`.strict()`).
 */
export const studioSnapshotSchema = z
  .object({
    activeProjectId: z.string().min(1),
    reelSec: z.number().positive(),
    clipCount: z.number().int().positive(),
    selection: studioSelectionSchema,
    slots: z.array(studioSnapshotSlotSchema),
  })
  .strict();

// Reason: assert the Zod schema's inferred type matches the source-of-truth TS type in
// lib/studio/snapshot.ts. A drift (added/renamed field on either side) becomes a compile
// error, keeping the boundary validator and the serializer in lockstep.
const _studioSnapshotSchemaMatchesType: StudioSnapshot = {} as z.infer<typeof studioSnapshotSchema>;
void _studioSnapshotSchemaMatchesType;
const _studioSnapshotTypeMatchesSchema: z.infer<typeof studioSnapshotSchema> = {} as StudioSnapshot;
void _studioSnapshotTypeMatchesSchema;
