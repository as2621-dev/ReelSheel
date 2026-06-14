"use client";

import { type DragEvent, useState } from "react";

/**
 * ImagePromptCard — the per-keyframe prompt card that sits below each frame's 9:16 MediaCard
 * in {@link FrameColumns}. Ported from the prototype's inline image-prompt block
 * (`documents/design-handoff/cc-studio.jsx`, the `FrameColumns` map body) and reconciled with
 * the N-keyframe model + reference/design-language.md "Frame columns" anatomy.
 *
 * Three stacked regions (top → bottom):
 *  1. an inline, removable **references-used** row that is an HTML5 **drop target** — each
 *     attached reference carries a role chip (face/pose/style/product/background/composition);
 *     when empty it shows the mono "drag references here" hint (turns to "drop to add" while hot).
 *  2. an editable Nano-Banana-Pro **prompt textarea** (11px, transparent).
 *  3. a bottom-right round green **Play** button that cycles this keyframe's LOCAL status
 *     `blank → gen → done` (no real generation — Phase 3 is local placeholder state only).
 *
 * State is local on purpose (no store field — Phase 3 is mock-only; Phase 4 swaps to Supabase):
 * per-frame references live **inside** this card; the keyframe generation status is **lifted to
 * {@link FrameColumns}** (and passed back as `status` + `onTogglePlay`) so the round Play button
 * here and the 9:16 MediaCard above it in the column stay in sync. `clipCount` is the only thing
 * the columns read from the store.
 *
 * **Drag-and-drop contract (documented for reconciliation with SP2's draggable swatches):**
 * the drop handler reads, in priority order:
 *   1. `dataTransfer.getData("application/x-reelsheel-ref")` — JSON `{ refId, refName, hue }`
 *      (the rich payload this card prefers).
 *   2. `dataTransfer.getData("text/plain")` — a bare reference id string (the prototype's
 *      `RefSwatch` sets this; the safe lowest-common-denominator).
 * If SP2's composer sets a different format, the orchestrator reconciles against these two keys.
 *
 * @example
 *   <ImagePromptCard frameIndex={0} initialPrompt="Macro detail…" status="done" onTogglePlay={cycle} />
 */

/** The shared drag MIME for a ReelSheel reference swatch (rich JSON payload). */
export const REF_DRAG_MIME = "application/x-reelsheel-ref";

/** Local keyframe generation status — purely visual placeholder for Phase 3. */
export type KeyframeStatus = "blank" | "gen" | "done";

/**
 * The role a reference plays in a prompt. Drives the small role chip shown on each attached ref.
 * Lifted from reference/design-language.md ("refs carry a role: face/pose/style/product/
 * background/composition").
 */
export type ReferenceRole = "face" | "pose" | "style" | "product" | "background" | "composition";

/** The set of roles cycled through when attaching successive references to a frame. */
const REFERENCE_ROLES: ReferenceRole[] = ["face", "pose", "style", "product", "background", "composition"];

/** A reference attached to this frame's prompt (local-only). */
interface AttachedReference {
  /** Stable id of the source library reference (the drag payload's id). */
  reference_id: string;
  /** Hue (0–359) for the swatch gradient — hashed from the id (matches the library swatch). */
  reference_hue: number;
  /** The role this reference plays in the prompt (face/pose/style/…). */
  reference_role: ReferenceRole;
}

export interface ImagePromptCardProps {
  /** Zero-based index of this frame within the N columns (drives the default role cycle). */
  frameIndex: number;
  /** Initial prompt text shown in the editable textarea. */
  initialPrompt?: string;
  /** Current local keyframe status (owned by {@link FrameColumns}; drives the Play button glyph). */
  status: KeyframeStatus;
  /** Cycle this keyframe's status one step (`blank → gen → done → blank`) in the parent. */
  onTogglePlay: () => void;
}

/**
 * Deterministically hash a reference id to a hue (0–359), matching the prototype's `hueFor`
 * (cc-studio.jsx) so a swatch keeps the same color in the library and inline on a frame.
 */
function hueForReferenceId(referenceId: string): number {
  let hue = 7;
  for (const character of referenceId) {
    hue = (hue * 31 + character.charCodeAt(0)) % 360;
  }
  return hue;
}

export function ImagePromptCard({
  frameIndex,
  initialPrompt = "",
  status,
  onTogglePlay,
}: ImagePromptCardProps): React.JSX.Element {
  const [attachedReferences, setAttachedReferences] = useState<AttachedReference[]>([]);
  const [isDropHot, setIsDropHot] = useState(false);

  /**
   * Attach a dropped reference to this frame (idempotent on id). The role is assigned by
   * cycling REFERENCE_ROLES, seeded by `frameIndex` so different frames bias toward different
   * roles without any store coupling.
   */
  const attachReference = (referenceId: string, referenceHue: number): void => {
    setAttachedReferences((current) => {
      if (current.some((reference) => reference.reference_id === referenceId)) {
        return current;
      }
      const role = REFERENCE_ROLES[(frameIndex + current.length) % REFERENCE_ROLES.length];
      return [...current, { reference_id: referenceId, reference_hue: referenceHue, reference_role: role }];
    });
  };

  const removeReference = (referenceId: string): void => {
    setAttachedReferences((current) => current.filter((reference) => reference.reference_id !== referenceId));
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDropHot(true);
  };

  const handleDragLeave = (): void => {
    setIsDropHot(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setIsDropHot(false);

    // Reason: prefer the rich JSON payload; fall back to the prototype's bare-id text/plain.
    const richPayload = event.dataTransfer.getData(REF_DRAG_MIME);
    if (richPayload) {
      try {
        const parsed = JSON.parse(richPayload) as { refId?: string; hue?: number };
        if (parsed.refId) {
          attachReference(parsed.refId, typeof parsed.hue === "number" ? parsed.hue : hueForReferenceId(parsed.refId));
          return;
        }
      } catch {
        // Reason: malformed JSON — fall through to the text/plain id below rather than throw.
      }
    }

    const plainId = event.dataTransfer.getData("text/plain");
    if (plainId) {
      attachReference(plainId, hueForReferenceId(plainId));
    }
  };

  return (
    <div
      style={{
        width: "100%",
        flex: 1,
        borderRadius: 12,
        border: "1px solid var(--border)",
        background: "var(--surface)",
        padding: "11px 12px",
        display: "flex",
        flexDirection: "column",
        gap: 9,
        boxShadow: "var(--shadow-sm)",
      }}
    >
      {/* references used — inline, removable, drop target (top) */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          display: "flex",
          gap: 6,
          alignItems: "center",
          flexWrap: "wrap",
          minHeight: 24,
          borderRadius: 8,
          padding: isDropHot ? "4px 5px" : 0,
          outline: isDropHot ? "1.5px dashed var(--accent)" : "none",
          background: isDropHot ? "var(--accent-soft)" : "transparent",
          transition: "background .12s",
        }}
      >
        {attachedReferences.map((reference) => (
          <span
            key={reference.reference_id}
            title={`${reference.reference_id} · ${reference.reference_role}`}
            style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 5, flex: "none" }}
          >
            {/* swatch tile (matches the library swatch color) */}
            <span
              style={{
                position: "relative",
                width: 24,
                height: 24,
                flex: "none",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: `linear-gradient(135deg, hsl(${reference.reference_hue} 46% 90%), hsl(${reference.reference_hue} 40% 80%))`,
                boxShadow: "var(--shadow-sm)",
              }}
            >
              <button
                type="button"
                onClick={() => removeReference(reference.reference_id)}
                title="Remove reference"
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
            </span>
            {/* role chip */}
            <span
              style={{
                fontFamily: "var(--mono)",
                fontSize: 8,
                fontWeight: 500,
                letterSpacing: ".04em",
                textTransform: "uppercase",
                color: "var(--accent-strong)",
                background: "var(--accent-soft)",
                border: "1px solid transparent",
                borderRadius: 999,
                padding: "2px 6px",
                whiteSpace: "nowrap",
              }}
            >
              {reference.reference_role}
            </span>
          </span>
        ))}
        {attachedReferences.length === 0 && (
          <span
            style={{
              fontFamily: "var(--mono)",
              fontSize: 8,
              color: isDropHot ? "var(--accent-strong)" : "var(--text-3)",
            }}
          >
            {isDropHot ? "drop to add" : "drag references here"}
          </span>
        )}
      </div>

      {/* editable prompt (middle) */}
      <textarea
        defaultValue={initialPrompt}
        spellCheck={false}
        placeholder="Describe this keyframe…"
        style={{
          minHeight: 86,
          resize: "none",
          border: "none",
          outline: "none",
          background: "transparent",
          fontFamily: "inherit",
          fontSize: 11,
          lineHeight: 1.5,
          color: "var(--text)",
          padding: 0,
        }}
      />

      {/* round Play button — cycles local blank → gen → done (bottom-right) */}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={onTogglePlay}
          title={
            status === "done"
              ? "Regenerate keyframe (cycles state)"
              : status === "gen"
                ? "Generating… (click to finish)"
                : "Generate keyframe"
          }
          style={{
            width: 30,
            height: 30,
            flex: "none",
            borderRadius: "50%",
            border: "none",
            background: "var(--accent)",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            boxShadow: "0 2px 8px -3px color-mix(in oklab, var(--accent) 60%, transparent)",
          }}
        >
          {status === "gen" ? (
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                border: "2px solid rgba(255,255,255,.45)",
                borderTopColor: "#fff",
                animation: "cc-spin .7s linear infinite",
              }}
            />
          ) : (
            <span
              style={{
                width: 0,
                height: 0,
                marginLeft: 2,
                borderTop: "5px solid transparent",
                borderBottom: "5px solid transparent",
                borderLeft: "8px solid #fff",
              }}
            />
          )}
        </button>
      </div>
    </div>
  );
}
