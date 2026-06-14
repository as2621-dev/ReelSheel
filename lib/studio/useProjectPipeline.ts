"use client";

import { useEffect, useState } from "react";
import type { Clip } from "@/lib/data/clips";
import type { Frame } from "@/lib/data/frames";
import { logger } from "@/lib/logger";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useStudioState } from "@/lib/studio/useStudioState";
import type { ClipRow, FrameRow } from "@/types/database";

/**
 * useProjectPipeline — live `frames` + `clips` for the active project, via Supabase Realtime.
 *
 * Binds the Studio's frame columns + reel editor to the **real** scaffolded pipeline rows
 * (Phase 4 SP4), replacing Phase 3's mock/local count. On mount (and whenever the active
 * project changes) it does one initial fetch of the project's frames/clips in slot order, then
 * subscribes to a Realtime channel filtered by `project_id` so inserts/updates/deletes push
 * straight into local state — no polling (reference/api-contracts.md "Realtime").
 *
 * The store's `activeProjectId` can still be a Phase 3 mock (non-uuid) rail entry; until the
 * user generates against a real Supabase project the id is not a uuid, so the hook stays idle
 * and returns empty rows (`hasActiveProject: false`). Callers fall back to the store's
 * `clipCount` placeholder so `/studio` renders for a brand-new session.
 *
 * Uses the **browser** client (anon key, RLS-bound) — never the service-role key. The
 * subscription and any in-flight initial fetch are torn down on unmount / project switch so a
 * project change never leaks a stale channel or races stale rows into the new project's view.
 *
 * @returns The live frame + clip rows (slot order), plus `isLoading` / `hasActiveProject`.
 *
 * @example
 *   const { frames, clips, hasActiveProject } = useProjectPipeline();
 *   const columnCount = hasActiveProject ? frames.length : clipCount; // store placeholder fallback
 */

/** What the hook exposes to the Studio components. */
export interface ProjectPipeline {
  /** Live keyframe rows for the active project, `frame_index` ascending. */
  frames: Frame[];
  /** Live clip rows for the active project, `clip_index` ascending. */
  clips: Clip[];
  /** True while the initial fetch for the current project is in flight. */
  isLoading: boolean;
  /** True when `activeProjectId` is a real Supabase project (a uuid) the hook subscribes to. */
  hasActiveProject: boolean;
}

/** RFC-4122 uuid shape — the store's mock rail ids (`proj-…`) are intentionally NOT uuids. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Module-scope monotonic counter that uniquifies each Realtime channel topic.
 *
 * Reason (Bug 1): `@supabase/ssr` `createSupabaseBrowserClient()` is a process singleton, so a
 * STABLE topic (`project-pipeline:<id>`) makes `supabase.channel(sameTopic)` return the channel
 * that a prior effect run already `.subscribe()`d (its `removeChannel` is async and may not have
 * finished — React StrictMode double-invoke, or `adoptProject` flipping the deps near-simultaneously).
 * Re-`.on()`-ing a subscribed channel throws `cannot add postgres_changes callbacks after subscribe()`,
 * crashing `/studio`. A per-effect-unique topic guarantees a brand-new, never-subscribed channel
 * every run, so `.on()` is always attached before `.subscribe()`.
 */
let channelNonceCounter = 0;

/** Map a snake_case `frames` row to the camelCase `Frame` domain type (mirrors `lib/data/frames.ts`). */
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

/** Map a snake_case `clips` row to the camelCase `Clip` domain type (mirrors `lib/data/clips.ts`). */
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

/** Insert-or-replace a row in a slot-ordered list, keyed by `id`, then re-sort by `slotOf`. */
function upsertSorted<TItem>(
  items: TItem[],
  next: TItem,
  idOf: (item: TItem) => string,
  slotOf: (item: TItem) => number,
): TItem[] {
  const withoutOld = items.filter((item) => idOf(item) !== idOf(next));
  return [...withoutOld, next].sort((left, right) => slotOf(left) - slotOf(right));
}

export function useProjectPipeline(): ProjectPipeline {
  const activeProjectId = useStudioState((state) => state.activeProjectId);
  const hasActiveProject = UUID_PATTERN.test(activeProjectId);

  const [frames, setFrames] = useState<Frame[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    // Idle when the active project is still a mock (non-uuid) rail entry — clear any prior
    // project's rows so the columns fall back to the store `clipCount` placeholder cleanly.
    if (!hasActiveProject) {
      setFrames([]);
      setClips([]);
      setIsLoading(false);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    // Reason: a project switch must not race the previous project's in-flight fetch into the
    // new project's state; this flag (flipped in cleanup) discards stale async results.
    let isActive = true;
    setIsLoading(true);
    setFrames([]);
    setClips([]);

    async function loadInitialRows(): Promise<void> {
      const [framesResult, clipsResult] = await Promise.all([
        supabase.from("frames").select().eq("project_id", activeProjectId).order("frame_index", { ascending: true }),
        supabase.from("clips").select().eq("project_id", activeProjectId).order("clip_index", { ascending: true }),
      ]);

      if (!isActive) return;

      if (framesResult.error) {
        logger.error("project_pipeline_initial_frames_failed", {
          projectId: activeProjectId,
          error_message: framesResult.error.message,
          fix_suggestion: "Check the `frames` RLS read policy for the signed-in owner.",
        });
      } else {
        setFrames((framesResult.data as FrameRow[]).map(mapRowToFrame));
      }

      if (clipsResult.error) {
        logger.error("project_pipeline_initial_clips_failed", {
          projectId: activeProjectId,
          error_message: clipsResult.error.message,
          fix_suggestion: "Check the `clips` RLS read policy for the signed-in owner.",
        });
      } else {
        setClips((clipsResult.data as ClipRow[]).map(mapRowToClip));
      }

      setIsLoading(false);
    }

    void loadInitialRows();

    // Realtime: one channel per project, filtered server-side by `project_id`. Inserts/updates
    // upsert into the slot-ordered list; deletes (re-generate clears the old skeleton) drop the
    // row. Requires `frames`/`clips` in the `supabase_realtime` publication (see migration 0003).
    //
    // Reason (Bug 1): the topic carries a per-effect-unique nonce so the singleton browser client
    // never hands back an already-`.subscribe()`d channel (which would throw on the `.on()` calls
    // below). Each effect run thus builds a fresh channel, `.on()` then `.subscribe()`, and the
    // cleanup `removeChannel`s exactly this instance.
    channelNonceCounter += 1;
    const channelTopic = `project-pipeline:${activeProjectId}:${channelNonceCounter}`;
    const channel = supabase
      .channel(channelTopic)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "frames", filter: `project_id=eq.${activeProjectId}` },
        (payload) => {
          if (!isActive) return;
          if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as Partial<FrameRow>).frame_id;
            setFrames((current) => current.filter((frame) => frame.frameId !== deletedId));
            return;
          }
          const frame = mapRowToFrame(payload.new as FrameRow);
          setFrames((current) => upsertSorted(current, frame, (item) => item.frameId, (item) => item.frameIndex));
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clips", filter: `project_id=eq.${activeProjectId}` },
        (payload) => {
          if (!isActive) return;
          if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as Partial<ClipRow>).clip_id;
            setClips((current) => current.filter((clip) => clip.clipId !== deletedId));
            return;
          }
          const clip = mapRowToClip(payload.new as ClipRow);
          setClips((current) => upsertSorted(current, clip, (item) => item.clipId, (item) => item.clipIndex));
        },
      )
      .subscribe();

    return () => {
      // Tear down on unmount / project switch: stop accepting async results, then drop the channel.
      isActive = false;
      void supabase.removeChannel(channel);
    };
  }, [activeProjectId, hasActiveProject]);

  return { frames, clips, isLoading, hasActiveProject };
}
