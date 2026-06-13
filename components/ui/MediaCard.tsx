import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/lib/icons";

/**
 * MediaCard — the 9:16 keyframe placeholder, ported from `.cc-media` / `Media`
 * (concepts.css + cc-shared.jsx) and reconciled with reference/design-language.md.
 *
 * State is communicated purely visually (design-language "Component anatomy & states"):
 *   - `done`  → diagonal stripe fill (the real image placeholder). Optional centered play badge.
 *   - `gen`   → `--accent-soft` background + centered 26px accent spinner (`cc-spin` .7s).
 *   - `blank` → `--bg-2`, empty (not started / queued), dimmed.
 *
 * The mission spec ("accent + spinner `gen`, use cc-spin .7s") supersedes the prototype's
 * scan-line treatment for `gen`; we render the 26px spinner per design-language. The scan
 * variant is intentionally dropped here (Rule 7: pick the more recent/tested spec, flag it).
 *
 * @example
 *   <MediaCard status="gen" width={74} />
 *   <MediaCard status="done" width={132} frameTag="F0" showPlay />
 */
export type MediaCardStatus = "done" | "gen" | "blank";

export interface MediaCardProps {
  /** Visual state. */
  status: MediaCardStatus;
  /** Card width in px (height derives from the 9:16 ratio). */
  width: number;
  /** Aspect ratio (width / height); defaults to 9:16. */
  ratio?: number;
  /** Optional mono frame tag pinned top-left (e.g. "F0"). */
  frameTag?: string;
  /** Optional center label for `blank`/`done` states (mono, tertiary). */
  label?: ReactNode;
  /** Show the round play badge (only meaningful for `done`). */
  showPlay?: boolean;
  /** Extra inline style merged last. */
  style?: CSSProperties;
}

/** Default center text per status when no explicit `label` is given. */
function defaultLabel(status: MediaCardStatus, label: ReactNode): ReactNode {
  if (status === "gen") return "rendering…";
  if (status === "blank") return "in queue";
  return label;
}

export function MediaCard({
  status,
  width,
  ratio = 9 / 16,
  frameTag,
  label,
  showPlay = false,
  style,
}: MediaCardProps): React.JSX.Element {
  const modifier = status === "gen" ? "cc-media--gen" : status === "blank" ? "cc-media--blank" : "";
  const centerLabel = defaultLabel(status, label);
  const showLabel = !(status === "done" && showPlay) && centerLabel != null;

  return (
    <div className={`cc-media ${modifier}`.trim()} style={{ width, aspectRatio: String(ratio), ...style }}>
      {frameTag && <span className="cc-media__frametag">{frameTag}</span>}
      {status === "gen" && <span className="cc-media__spinner" />}
      {status === "done" && showPlay && (
        <span className="cc-media__play">
          <Icon.play />
        </span>
      )}
      {showLabel && <span className="cc-media__label">{centerLabel}</span>}
    </div>
  );
}

/**
 * MediaCardStyles — scoped CSS for `.cc-media`, ported from concepts.css with the
 * design-language `gen` spinner substituted for the scan line. Mount once per page.
 */
export function MediaCardStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-media {
        position: relative; border-radius: 11px; overflow: hidden;
        background: repeating-linear-gradient(45deg, var(--surface-2) 0 9px, var(--surface-3) 9px 18px);
        border: 1px solid var(--border); display: grid; place-items: center;
      }
      .cc-media--gen {
        background: var(--accent-soft);
        border-color: color-mix(in oklab, var(--accent) 28%, transparent);
      }
      .cc-media--blank { background: var(--bg-2); opacity: .62; }
      .cc-media__label {
        font-family: var(--mono); font-size: 9.5px; letter-spacing: .03em;
        color: var(--text-3); text-align: center; padding: 6px; line-height: 1.45;
      }
      .cc-media__spinner {
        width: 26px; height: 26px; border-radius: 50%;
        border: 3px solid color-mix(in oklab, var(--accent) 30%, transparent);
        border-top-color: var(--accent); animation: cc-spin .7s linear infinite;
      }
      .cc-media__frametag {
        position: absolute; top: 6px; left: 6px; font-family: var(--mono);
        font-size: 9px; font-weight: 500; padding: 2px 6px; border-radius: 6px;
        background: rgba(255,255,255,.9); color: var(--text-2); border: 1px solid var(--border);
      }
      .cc-media__play {
        width: 30px; height: 30px; border-radius: 50%; background: rgba(255,255,255,.94);
        display: grid; place-items: center; box-shadow: var(--shadow-sm);
      }
      .cc-media__play svg { width: 13px; height: 13px; color: var(--text); margin-left: 2px; }
    `}</style>
  );
}
