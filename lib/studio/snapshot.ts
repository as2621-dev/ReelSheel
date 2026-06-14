/**
 * Studio snapshot — a pure projection of the live Studio screen into a compact,
 * serializable view-state for the chat agent (Phase 5, Sub-phase 1).
 *
 * The chat "sees the screen" by receiving the **same state the right panel renders
 * from** (the `useStudioState` / `useProjectPipeline` hooks), serialized here to a typed
 * snapshot — never by reading the DOM or sending a screenshot (phase Design invariant).
 * `buildStudioSnapshot` is therefore the canonical projection: faithful to the screen by
 * construction.
 *
 * `buildStudioSnapshot` is a **pure function** (CLAUDE.md Rule 5 — deterministic logic is
 * code): no fetches, no DOM access, no `Date.now()` / side effects. It reads only the
 * already-loaded client state passed as its argument. It does NOT call hooks — downstream
 * sub-phases (SP2/SP3) build the `StudioSnapshotInput` from the live hooks and pass it in.
 *
 * Slot assembly respects the 1:1:1 slot model (reference/api-contracts.md): slot `i`
 * (1..clipCount) joins scene[i], frame[i], clip[i] by their index fields. A fully empty /
 * pre-Generate project (no scenes, frames, or clips) yields a **zero-slot** snapshot, not a
 * throw. Long `sceneDescription` / `framePrompt` text is truncated to `SNAPSHOT_TEXT_CAP`.
 */

import type { Clip } from "@/lib/data/clips";
import type { Frame } from "@/lib/data/frames";
import type { Scene } from "@/lib/data/scenes";
import type { PipelineStatus } from "@/types/database";

/**
 * Character cap for the free-text fields carried in a snapshot slot
 * (`sceneDescription`, `framePrompt`). Caps the per-slot payload so the assembled chat
 * context stays small (Rule 6 — token budgets are not advisory). When a field is longer it
 * is cut to this many characters and an ellipsis `…` is appended.
 */
export const SNAPSHOT_TEXT_CAP = 280;

/**
 * Status used for a slot whose frame/clip row is absent (e.g. scenes exist but the
 * frame/clip skeleton has not been scaffolded yet). `'blank'` matches the DB default for a
 * freshly created, ungenerated row (`types/database.ts`), so a missing row reads the same as
 * an un-started one rather than inventing a new state.
 */
const MISSING_ROW_STATUS: PipelineStatus = "blank";

/** Which Studio panel the user is focused on (the three-column layout). */
export type StudioPanel = "chat" | "frames" | "editor";

/**
 * The user's current on-screen selection. Any field may be `null` (nothing selected, or a
 * panel with no per-slot selection). Indices are 1-based slot indices (`1..clipCount`),
 * matching `sceneIndex` / `frameIndex` / `clipIndex`.
 */
export interface StudioSelection {
  /** The focused panel/tab, or `null` if unfocused / unknown. */
  activePanel: StudioPanel | null;
  /** 1-based index of the selected scene, or `null`. */
  selectedSceneIndex: number | null;
  /** 1-based index of the selected frame/keyframe, or `null`. */
  selectedFrameIndex: number | null;
  /** 1-based index of the selected clip, or `null`. */
  selectedClipIndex: number | null;
}

/**
 * One slot's compact summary — the per-clip projection of scene + frame + clip the chat
 * reads as "here is slot `i` on the screen right now".
 */
export interface StudioSnapshotSlot {
  /** 1-based slot index (`1..clipCount`). */
  slotIndex: number;
  /** Scene title for the slot, or `""` when the scene row is missing. */
  sceneTitle: string;
  /** Scene visual brief, truncated to `SNAPSHOT_TEXT_CAP`; `""` when missing. */
  sceneDescription: string;
  /** Keyframe lifecycle status (`'blank'` when the frame row is missing). */
  frameStatus: PipelineStatus;
  /** Whether the keyframe has a rendered image (`frame.imagePath != null`). */
  frameHasImage: boolean;
  /** Keyframe image prompt, truncated to `SNAPSHOT_TEXT_CAP`; `""` when missing. */
  framePrompt: string;
  /** Clip lifecycle status (`'blank'` when the clip row is missing). */
  clipStatus: PipelineStatus;
  /** Clip duration in seconds (`0` when the clip row is missing). */
  clipDurationSec: number;
}

/** The serialized view-state the chat agent receives for the current screen. */
export interface StudioSnapshot {
  /** The active project's id (a Supabase uuid, or the Phase 3 mock rail id). */
  activeProjectId: string;
  /** Total reel length in seconds (10..60), already parsed from the store's label. */
  reelSec: number;
  /** Number of clip slots (2..6). */
  clipCount: number;
  /** The user's current on-screen selection. */
  selection: StudioSelection;
  /** One entry per slot (`1..clipCount`); empty for a pre-Generate project. */
  slots: StudioSnapshotSlot[];
}

/**
 * Input bundle for {@link buildStudioSnapshot} — the already-loaded client state.
 *
 * SP3 builds this at chat send-time from the live hooks:
 *   - `activeProjectId`, `reelSec`, `clipCount`, `selection` ← `useStudioState`
 *   - `scenes` ← `useStudioState().scenes`
 *   - `frames`, `clips` ← `useProjectPipeline()`
 *
 * The serializer never fetches these; it only projects them.
 */
export interface StudioSnapshotInput {
  activeProjectId: string;
  /** Reel length in seconds — caller parses the store's `"60s"` label to `60`. */
  reelSec: number;
  /** Slot count (2..6) — the store's `clipCount`. */
  clipCount: number;
  /** Current selection; pass an all-`null` selection when nothing is focused. */
  selection: StudioSelection;
  /** Loaded scenes for the active project (any order; joined by `sceneIndex`). */
  scenes: readonly Scene[];
  /** Loaded frames for the active project (any order; joined by `frameIndex`). */
  frames: readonly Frame[];
  /** Loaded clips for the active project (any order; joined by `clipIndex`). */
  clips: readonly Clip[];
}

/**
 * Truncate free-text to `SNAPSHOT_TEXT_CAP`, appending `…` when cut.
 *
 * Pure and deterministic. A `null`/`undefined`/empty value maps to `""` so a missing row
 * never leaks `undefined` into the serialized snapshot.
 *
 * @param text The text to cap (may be empty).
 * @returns The text unchanged if within the cap, else the first `SNAPSHOT_TEXT_CAP`
 *   characters followed by `…`.
 */
function truncateForSnapshot(text: string): string {
  if (text.length <= SNAPSHOT_TEXT_CAP) {
    return text;
  }
  return `${text.slice(0, SNAPSHOT_TEXT_CAP)}…`;
}

/**
 * Whether the project has any loaded pipeline rows at all.
 *
 * A fully empty / pre-Generate project (no scenes, frames, or clips) yields a zero-slot
 * snapshot rather than `clipCount` empty placeholder slots — so the chat reads "no pipeline
 * yet" instead of a misleading skeleton (phase DoD).
 */
function hasAnyPipelineRows(input: StudioSnapshotInput): boolean {
  return input.scenes.length > 0 || input.frames.length > 0 || input.clips.length > 0;
}

/**
 * Build the compact, serializable Studio snapshot from already-loaded client state.
 *
 * Pure: no I/O, no DOM, no clock. Slot `i` (1..clipCount) joins scene[i], frame[i], clip[i]
 * by their index fields; a missing row in a slot fills defensible defaults (empty title,
 * `'blank'` status, `0` duration) rather than throwing. A fully empty project yields
 * `slots: []`.
 *
 * @param input The loaded reel config + selection + scenes/frames/clips arrays.
 * @returns The serialized view-state (`slots.length === clipCount` for any project with at
 *   least one loaded row; `slots: []` for a fully empty project).
 *
 * @example
 *   const snapshot = buildStudioSnapshot({
 *     activeProjectId: "…uuid…",
 *     reelSec: 60,
 *     clipCount: 4,
 *     selection: { activePanel: "frames", selectedSceneIndex: 2,
 *                  selectedFrameIndex: 2, selectedClipIndex: null },
 *     scenes, frames, clips, // loaded from the hooks
 *   });
 *   snapshot.slots.length; // 4
 *   snapshot.slots[1].sceneTitle; // scene at sceneIndex 2
 */
export function buildStudioSnapshot(input: StudioSnapshotInput): StudioSnapshot {
  const baseSnapshot: Omit<StudioSnapshot, "slots"> = {
    activeProjectId: input.activeProjectId,
    reelSec: input.reelSec,
    clipCount: input.clipCount,
    selection: input.selection,
  };

  if (!hasAnyPipelineRows(input)) {
    return { ...baseSnapshot, slots: [] };
  }

  // Reason: scenes/frames/clips arrive in any order; index them by their 1-based slot index
  // so the 1:1:1 join is O(1) per slot and order-independent.
  const sceneByIndex = new Map<number, Scene>(input.scenes.map((scene) => [scene.sceneIndex, scene]));
  const frameByIndex = new Map<number, Frame>(input.frames.map((frame) => [frame.frameIndex, frame]));
  const clipByIndex = new Map<number, Clip>(input.clips.map((clip) => [clip.clipIndex, clip]));

  const slots: StudioSnapshotSlot[] = [];
  for (let slotIndex = 1; slotIndex <= input.clipCount; slotIndex++) {
    const scene = sceneByIndex.get(slotIndex);
    const frame = frameByIndex.get(slotIndex);
    const clip = clipByIndex.get(slotIndex);

    slots.push({
      slotIndex,
      sceneTitle: scene?.sceneTitle ?? "",
      sceneDescription: truncateForSnapshot(scene?.sceneDescription ?? ""),
      frameStatus: frame?.status ?? MISSING_ROW_STATUS,
      frameHasImage: frame?.imagePath != null,
      framePrompt: truncateForSnapshot(frame?.imagePrompt ?? ""),
      clipStatus: clip?.status ?? MISSING_ROW_STATUS,
      clipDurationSec: clip?.durationSeconds ?? 0,
    });
  }

  return { ...baseSnapshot, slots };
}
