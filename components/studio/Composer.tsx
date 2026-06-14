"use client";

import { useState } from "react";
import { MiniDropdown, MiniDropdownStyles } from "@/components/ui/MiniDropdown";
import type { Project } from "@/lib/data/projects";
import type { Scene } from "@/lib/data/scenes";
import { logger } from "@/lib/logger";
import {
  type ClipCount,
  type ReelLength,
  useStudioState,
} from "@/lib/studio/useStudioState";

/**
 * Composer — the bottom-of-chat composer, ported from cc-studio.jsx (the composer block)
 * and reference/design-language.md ("Composer").
 *
 * Anatomy (top → bottom), mounted at the bottom of {@link ChatPanel}:
 * 1. A persistent, horizontally-scrolling **reference library**: 40×40 draggable swatches
 *    (hue-hashed gradient per id, drag-handle dots, ✕ remove badge on hover) + a dashed ＋
 *    add tile. The swatch list is **local component state** — there is no store field for
 *    references (they're composer-only in Phase 3), so it stays local here.
 * 2. A 1px divider.
 * 3. A 2-row "Describe the scene you imagine…" textarea (uncontrolled — Phase 4 wires it).
 * 4. A control row: an upward-opening **reel-length** {@link MiniDropdown} (10/15/20/30/45/60s)
 *    and a **clip-count** {@link MiniDropdown} (2–6, labelled "clips"), both writing to
 *    `useStudioState` (`setReelLen` / `setClipCount`); plus a round green **Generate** button.
 *
 * Zero props — every reel-config value is pulled from / pushed to `useStudioState` so the
 * frame columns and editor stay in lockstep. Styling is inline-token-driven, matching the
 * prototype's `style={{ ... var(--token) ... }}` convention (and the Phase 1 primitives).
 *
 * @example
 *   <Composer />
 */

/** A single reference image in the persistent composer library (composer-local, Phase 3). */
interface ReferenceItem {
  /** Stable id — also seeds the hue hash for the swatch gradient. */
  reference_id: string;
  /** Original filename (shown as the swatch tooltip). */
  reference_name: string;
}

/** Seed library, lifted from the prototype's `library` state (cc-studio.jsx). */
const DEFAULT_LIBRARY: ReferenceItem[] = [
  { reference_id: "r1", reference_name: "barista_look.jpg" },
  { reference_id: "r2", reference_name: "shop_interior.png" },
  { reference_id: "r3", reference_name: "warm_grade.png" },
  { reference_id: "r4", reference_name: "cup_detail.jpg" },
];

/** Reel-length options, in the order the prototype lists them. */
const REEL_LENGTH_OPTIONS: readonly ReelLength[] = ["10s", "15s", "20s", "30s", "45s", "60s"];

/** Clip-count options as display strings (MiniDropdown is string-typed). */
const CLIP_COUNT_OPTIONS: readonly string[] = ["2", "3", "4", "5", "6"];

/** A project id only hits the API once it's a real Supabase uuid (mock rail ids are not). */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parse a reel-length option string (e.g. "60s") into whole seconds for the API body. */
function parseReelSeconds(reelLen: ReelLength): number {
  return Number.parseInt(reelLen, 10);
}

/**
 * Hash a reference id into a stable hue (0–359), ported verbatim from the prototype's
 * `hueFor` so a given id always renders the same gradient across the library and frames.
 */
function hueForReferenceId(referenceId: string): number {
  let hue = 7;
  for (const character of referenceId) {
    hue = (hue * 31 + character.charCodeAt(0)) % 360;
  }
  return hue;
}

/** Clock glyph for the reel-length pill — copied from the prototype's `EIcon.clock`. */
function ClockGlyph(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ color: "var(--text-2)" }}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 1.8" />
    </svg>
  );
}

/** Clips glyph for the clip-count pill — copied from the prototype's `EIcon.clips`. */
function ClipsGlyph(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ color: "var(--text-2)" }}
    >
      <rect x="3" y="7" width="12" height="10" rx="1.6" />
      <path d="M15 10l5-2.2v8.4L15 14" />
    </svg>
  );
}

/** Plus glyph for the add-reference tile — copied from the prototype's `EIcon.plus`. */
function PlusGlyph(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Props for a single draggable reference swatch in the library. */
interface ReferenceSwatchProps {
  /** The reference this swatch represents. */
  referenceItem: ReferenceItem;
  /** Removes this reference from the library (fires on the ✕ badge). */
  onRemove: () => void;
}

/**
 * ReferenceSwatch — a 40×40 hue-hashed gradient tile, draggable out of the library
 * (so it can later be dropped onto a frame's references row) and removable via a ✕ badge
 * that appears on hover. Ported from the prototype's `RefSwatch` (library variant).
 */
function ReferenceSwatch({ referenceItem, onRemove }: ReferenceSwatchProps): React.JSX.Element {
  const [isHovered, setIsHovered] = useState(false);
  const hue = hueForReferenceId(referenceItem.reference_id);

  return (
    <div
      title={referenceItem.reference_name}
      draggable
      onDragStart={(dragEvent) => {
        // Reason: carry the reference id so a frame's references row can read it on drop.
        dragEvent.dataTransfer.setData("text/plain", referenceItem.reference_id);
        dragEvent.dataTransfer.effectAllowed = "copy";
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        position: "relative",
        width: 40,
        height: 40,
        flex: "none",
        borderRadius: 9,
        border: "1px solid var(--border)",
        background: `linear-gradient(135deg, hsl(${hue} 46% 90%), hsl(${hue} 40% 80%))`,
        boxShadow: "var(--shadow-sm)",
        cursor: "grab",
      }}
    >
      {/* drag-handle dots, bottom-right (prototype RefSwatch) */}
      <span style={{ position: "absolute", bottom: 2, right: 3, display: "flex", gap: 1.5, opacity: 0.5 }}>
        {[0, 1].map((dotIndex) => (
          <span key={dotIndex} style={{ width: 2, height: 8, borderRadius: 1, background: "rgba(31,41,33,.5)" }} />
        ))}
      </span>
      {isHovered && (
        <button
          type="button"
          aria-label={`Remove ${referenceItem.reference_name}`}
          onClick={(clickEvent) => {
            clickEvent.stopPropagation();
            onRemove();
          }}
          style={{
            position: "absolute",
            top: -5,
            right: -5,
            width: 15,
            height: 15,
            borderRadius: "50%",
            border: "none",
            background: "var(--text)",
            color: "#fff",
            fontSize: 10,
            lineHeight: 1,
            cursor: "pointer",
            display: "grid",
            placeItems: "center",
            padding: 0,
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}

export default function Composer(): React.JSX.Element {
  const reelLen = useStudioState((state) => state.reelLen);
  const clipCount = useStudioState((state) => state.clipCount);
  const setReelLen = useStudioState((state) => state.setReelLen);
  const setClipCount = useStudioState((state) => state.setClipCount);
  const activeProjectId = useStudioState((state) => state.activeProjectId);
  const scenes = useStudioState((state) => state.scenes);
  const adoptProject = useStudioState((state) => state.adoptProject);
  const setScenes = useStudioState((state) => state.setScenes);

  // Reason: references have no store field (composer-only in Phase 3) — keep them local.
  const [library, setLibrary] = useState<ReferenceItem[]>(DEFAULT_LIBRARY);
  const [isGenerating, setIsGenerating] = useState(false);

  /**
   * Ensure a real Supabase project is active. The projects rail still seeds mock (non-uuid)
   * ids; Generate needs a real uuid, so if the active project isn't one we create one via
   * `POST /api/projects` and adopt its id before generating.
   *
   * @returns The real project uuid to generate against, or `null` if creation failed.
   */
  async function ensureRealProjectId(): Promise<string | null> {
    if (UUID_PATTERN.test(activeProjectId)) {
      return activeProjectId;
    }
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      logger.error("composer_create_project_failed", {
        status: response.status,
        fix_suggestion: "Confirm the session; a project is required before generating.",
      });
      return null;
    }
    const payload = (await response.json()) as { project: Project };
    adoptProject(payload.project.projectId, payload.project.projectName);
    return payload.project.projectId;
  }

  /**
   * Generate handler: bootstrap a real project if needed, then `POST /api/generate` with the
   * current reel config; on success surface the returned scenes via the store.
   */
  async function handleGenerate(): Promise<void> {
    if (isGenerating) {
      return;
    }
    setIsGenerating(true);
    try {
      const projectId = await ensureRealProjectId();
      if (!projectId) {
        return;
      }
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          reelSec: parseReelSeconds(reelLen),
          clipCount,
        }),
      });
      if (!response.ok) {
        logger.error("composer_generate_failed", {
          projectId,
          status: response.status,
          fix_suggestion: "Confirm the session, project ownership, and Claude SDK auth.",
        });
        return;
      }
      const payload = (await response.json()) as { scenes: Scene[] };
      setScenes(payload.scenes);
    } catch (generateError) {
      logger.error("composer_generate_threw", {
        error_message: generateError instanceof Error ? generateError.message : "unknown error",
        fix_suggestion: "Check the /api/generate handler and network connectivity.",
      });
    } finally {
      setIsGenerating(false);
    }
  }

  function addReferenceToLibrary(): void {
    setLibrary((currentLibrary) => {
      const nextIndex = currentLibrary.length + 1;
      const newReference: ReferenceItem = {
        reference_id: `r${nextIndex}_${Date.now().toString().slice(-4)}`,
        reference_name: `ref_${String(nextIndex).padStart(2, "0")}.png`,
      };
      return [...currentLibrary, newReference];
    });
  }

  function removeReferenceFromLibrary(referenceId: string): void {
    setLibrary((currentLibrary) => currentLibrary.filter((item) => item.reference_id !== referenceId));
  }

  return (
    <div
      style={{
        padding: 14,
        borderTop: "1px solid var(--border)",
        background: "var(--surface)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {/* Reason: StudioLayout mounts only ChatPanelStyles; the composer ships its own
          MiniDropdown CSS so the upward-opening pills render on the studio page too. */}
      <MiniDropdownStyles />

      {/* reference library + divider */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", overflowX: "auto", paddingBottom: 2 }}>
          {library.map((referenceItem) => (
            <ReferenceSwatch
              key={referenceItem.reference_id}
              referenceItem={referenceItem}
              onRemove={() => removeReferenceFromLibrary(referenceItem.reference_id)}
            />
          ))}
          <button
            type="button"
            title="Add reference image"
            aria-label="Add reference image"
            onClick={addReferenceToLibrary}
            style={{
              width: 40,
              height: 40,
              flex: "none",
              borderRadius: 9,
              border: "1.5px dashed var(--border-2)",
              background: "var(--surface)",
              color: "var(--text-2)",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            <PlusGlyph />
          </button>
        </div>
        <div style={{ height: 1, background: "var(--border)" }} />
      </div>

      {/* prompt textarea — uncontrolled in Phase 3 (Phase 4 wires it to chat→script) */}
      <textarea
        rows={2}
        placeholder="Describe the scene you imagine…"
        spellCheck={false}
        style={{
          width: "100%",
          boxSizing: "border-box",
          resize: "none",
          border: "none",
          outline: "none",
          background: "transparent",
          fontFamily: "inherit",
          fontSize: 13.5,
          lineHeight: 1.5,
          color: "var(--text)",
        }}
      />

      {/* control row — upward dropdowns (write the store) + round Generate button */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <MiniDropdown
          icon={<ClockGlyph />}
          value={reelLen}
          options={REEL_LENGTH_OPTIONS}
          // Reason: MiniDropdown is string-typed; values are exactly the store's ReelLength strings.
          onChange={(nextValue) => setReelLen(nextValue as ReelLength)}
        />
        <MiniDropdown
          icon={<ClipsGlyph />}
          value={String(clipCount)}
          options={CLIP_COUNT_OPTIONS}
          renderOption={(optionValue) => `${optionValue} clips`}
          // Reason: bridge the string-typed dropdown back to the store's narrowed ClipCount union.
          onChange={(nextValue) => setClipCount(Number(nextValue) as ClipCount)}
        />
        <button
          type="button"
          title="Generate"
          aria-label="Generate"
          disabled={isGenerating}
          onClick={() => void handleGenerate()}
          style={{
            marginLeft: "auto",
            width: 34,
            height: 34,
            flex: "none",
            borderRadius: "50%",
            border: "none",
            background: "var(--accent)",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            cursor: isGenerating ? "default" : "pointer",
            opacity: isGenerating ? 0.6 : 1,
            boxShadow: "0 2px 10px -3px color-mix(in oklab, var(--accent) 60%, transparent)",
          }}
        >
          {/* CSS-triangle play glyph, ported verbatim from the prototype's Generate button */}
          <span
            style={{
              width: 0,
              height: 0,
              marginLeft: 2,
              borderTop: "6px solid transparent",
              borderBottom: "6px solid transparent",
              borderLeft: "10px solid #fff",
            }}
          />
        </button>
      </div>

      {/* generated scenes — surfaced after Generate (SP3). SP4 rebinds the frame columns to
          the real pipeline rows; this gives immediate feedback that the script + scenes saved. */}
      {scenes.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--text-2)" }}>
            Scenes ({scenes.length})
          </div>
          {scenes.map((scene) => (
            <div
              key={scene.sceneId}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 9,
                background: "var(--surface)",
                padding: "7px 10px",
                display: "flex",
                flexDirection: "column",
                gap: 2,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)" }}>
                  {scene.sceneIndex}. {scene.sceneTitle}
                </span>
                <span style={{ fontSize: 11, color: "var(--text-2)", flex: "none" }}>{scene.sceneSpanLabel}</span>
              </div>
              <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--text-2)" }}>
                {scene.sceneDescription}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
