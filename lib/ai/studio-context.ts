/**
 * Studio context renderer — turns a {@link StudioSnapshot} into a deterministic, compact
 * text block the chat model reads as "here is what the user can see right now" (Phase 5,
 * Sub-phase 2).
 *
 * The snapshot is the canonical projection of the live Studio screen (the same state the
 * right panel renders from — phase Design invariant). This module flattens it to a small,
 * token-bounded string injected ahead of the conversation so Claude grounds its answer in
 * *this* reel in *this* state.
 *
 * `renderStudioContext` is deterministic and side-effect-free **except** for one structured
 * log (`studio_context_truncated`) emitted when the snapshot is too large and slots must be
 * summarized — never silently dropped (CLAUDE.md Rule 12). The token budget itself is a hard
 * rule (Rule 6), enforced here via {@link STUDIO_CONTEXT_MAX_CHARS}.
 */

import type { StudioSnapshot, StudioSnapshotSlot } from "@/lib/studio/snapshot";
import { logger } from "@/lib/logger";

/**
 * Maximum characters in the rendered context block (a char-based proxy for tokens).
 *
 * Reason: tokens are model-internal and not cheaply countable client-side, so we cap
 * characters as a conservative proxy. Assuming ~4 characters per token (a standard English
 * rule of thumb), 6000 chars ≈ 1500 tokens — a small, safe slice of the prompt budget for
 * screen context (CLAUDE.md Rule 6: token budgets are not advisory). The selected slot is
 * always kept full-fidelity; slots furthest from the selection are summarized first when the
 * full rendering would exceed this cap.
 */
export const STUDIO_CONTEXT_MAX_CHARS = 6000;

/** Header line that opens every rendered context block. */
const CONTEXT_HEADER = "[CURRENT STUDIO SCREEN]";

/** Rendered when the snapshot carries no pipeline slots (pre-Generate project). */
const NO_PIPELINE_LINE = "Pipeline: none yet — the user has not generated scenes/frames/clips for this reel.";

/**
 * Render one slot as a full-fidelity one-liner (title, statuses, prompt, duration).
 *
 * Deterministic and pure. Empty fields are rendered as a literal `(empty)` placeholder so the
 * model never sees a dangling label.
 *
 * @param slot The slot to render.
 * @param isSelected Whether this slot is the user's current selection (marked in the line).
 * @returns A single-line description of the slot.
 */
function renderSlotFull(slot: StudioSnapshotSlot, isSelected: boolean): string {
  const selectionMarker = isSelected ? " <- SELECTED" : "";
  const title = slot.sceneTitle.length > 0 ? slot.sceneTitle : "(untitled)";
  const prompt = slot.framePrompt.length > 0 ? slot.framePrompt : "(no prompt)";
  const description = slot.sceneDescription.length > 0 ? slot.sceneDescription : "(no description)";
  return [
    `Slot ${slot.slotIndex}${selectionMarker}: "${title}"`,
    ` | frame=${slot.frameStatus}${slot.frameHasImage ? " (has image)" : ""}`,
    ` | clip=${slot.clipStatus} (${slot.clipDurationSec}s)`,
    `\n  scene: ${description}`,
    `\n  framePrompt: ${prompt}`,
  ].join("");
}

/**
 * Render one slot as a terse summary (status only — no scene/prompt text).
 *
 * Used for slots furthest from the selection when the full rendering would exceed the cap.
 * Still names the slot and its statuses so nothing is silently dropped (Rule 12).
 *
 * @param slot The slot to summarize.
 * @returns A single compact line.
 */
function renderSlotSummary(slot: StudioSnapshotSlot): string {
  const title = slot.sceneTitle.length > 0 ? slot.sceneTitle : "(untitled)";
  return `Slot ${slot.slotIndex}: "${title}" | frame=${slot.frameStatus} | clip=${slot.clipStatus} (${slot.clipDurationSec}s) [summarized]`;
}

/**
 * The slot index (1-based) the user currently has selected, derived from the selection's
 * scene/frame/clip indices. Prefers scene, then frame, then clip (all are the same 1-based
 * slot index in the 1:1:1 model). Returns `null` when nothing per-slot is selected.
 */
function selectedSlotIndex(snapshot: StudioSnapshot): number | null {
  const { selectedSceneIndex, selectedFrameIndex, selectedClipIndex } = snapshot.selection;
  return selectedSceneIndex ?? selectedFrameIndex ?? selectedClipIndex ?? null;
}

/**
 * Order slot indices by distance from the selection (furthest first) so the furthest slots
 * are the first candidates to be summarized when over budget. With no selection, fall back to
 * a defensible order: latest slots first (keep the earliest, summarize later ones).
 *
 * @param slots The snapshot slots.
 * @param selectedIndex The selected slot index, or `null`.
 * @returns Array positions (0-based into `slots`) ordered furthest-from-selection first.
 */
function slotPositionsFurthestFirst(slots: readonly StudioSnapshotSlot[], selectedIndex: number | null): number[] {
  const positions = slots.map((_, position) => position);
  if (selectedIndex == null) {
    // Reason: no selection → keep earliest slots full, summarize later ones first.
    return positions.slice().reverse();
  }
  // Reason: summarize the slots whose slotIndex is furthest from the selection first; the
  // selected slot (distance 0) sorts last so it is the last thing ever summarized.
  return positions
    .slice()
    .sort((a, b) => Math.abs(slots[b].slotIndex - selectedIndex) - Math.abs(slots[a].slotIndex - selectedIndex));
}

/**
 * Assemble the full (uncapped) header + reel-config + selection lines that always render.
 */
function renderPreambleLines(snapshot: StudioSnapshot, selectedIndex: number | null): string[] {
  const selectionDescription =
    selectedIndex != null
      ? `Selection: slot ${selectedIndex} (panel: ${snapshot.selection.activePanel ?? "unknown"}).`
      : `Selection: none (panel: ${snapshot.selection.activePanel ?? "unknown"}).`;
  return [
    CONTEXT_HEADER,
    `Reel: ${snapshot.reelSec}s across ${snapshot.clipCount} clip(s). Project ${snapshot.activeProjectId}.`,
    selectionDescription,
  ];
}

/**
 * Render a deterministic, token-bounded context block describing the current Studio screen.
 *
 * The selected slot is always called out and kept full-fidelity. When the full rendering
 * would exceed {@link STUDIO_CONTEXT_MAX_CHARS}, slots furthest from the selection are
 * collapsed to terse summaries first (Rule 6), and the truncation is logged via
 * `studio_context_truncated` — never silently dropped (Rule 12). An empty snapshot (no slots)
 * renders a valid "no pipeline yet" block rather than throwing.
 *
 * @param snapshot The serialized current screen (from `buildStudioSnapshot`).
 * @returns A compact text block ≤ {@link STUDIO_CONTEXT_MAX_CHARS} characters.
 *
 * @example
 *   const context = renderStudioContext(snapshot);
 *   // "[CURRENT STUDIO SCREEN]\nReel: 60s across 4 clip(s)...\nSlot 2 <- SELECTED: ..."
 */
export function renderStudioContext(snapshot: StudioSnapshot): string {
  const selectedIndex = selectedSlotIndex(snapshot);
  const preambleLines = renderPreambleLines(snapshot, selectedIndex);

  if (snapshot.slots.length === 0) {
    return [...preambleLines, NO_PIPELINE_LINE].join("\n");
  }

  // Start with every slot at full fidelity, then summarize furthest-first until under cap.
  const renderedByPosition: string[] = snapshot.slots.map((slot) =>
    renderSlotFull(slot, slot.slotIndex === selectedIndex),
  );
  const summarizeOrder = slotPositionsFurthestFirst(snapshot.slots, selectedIndex);

  const assemble = (): string => [...preambleLines, ...renderedByPosition].join("\n");

  let summarizedCount = 0;
  for (const position of summarizeOrder) {
    if (assemble().length <= STUDIO_CONTEXT_MAX_CHARS) {
      break;
    }
    // Reason: never summarize the selected slot — it is the one the user is looking at.
    if (snapshot.slots[position].slotIndex === selectedIndex) {
      continue;
    }
    renderedByPosition[position] = renderSlotSummary(snapshot.slots[position]);
    summarizedCount += 1;
  }

  const rendered = assemble();

  if (summarizedCount > 0) {
    logger.warn("studio_context_truncated", {
      projectId: snapshot.activeProjectId,
      totalSlots: snapshot.slots.length,
      summarizedSlots: summarizedCount,
      selectedSlotIndex: selectedIndex,
      renderedChars: rendered.length,
      maxChars: STUDIO_CONTEXT_MAX_CHARS,
      fix_suggestion:
        "Snapshot exceeded the context char budget; slots furthest from the selection were summarized. Reduce slot text or raise STUDIO_CONTEXT_MAX_CHARS if the model needs more.",
    });
  }

  return rendered;
}
