import type { ReactNode } from "react";

/**
 * Chip — status chip ported from the prototype's `Status` + `.cc-chip` (concepts.css / cc-shared.jsx).
 *
 * Three canonical statuses (matching reference/design-language.md "Status chip"):
 *   - `ready`     → green dot + "Ready"   (prototype `done` → `.cc-chip.done`).
 *   - `rendering` → spinner + "Generating" (prototype `gen` → `.cc-chip.run`).
 *   - `queued`    → plain "Queued"        (prototype `queued` → `.cc-chip.queue`).
 *
 * Labels mirror the prototype exactly ("Ready" / "Generating" / "Queued"). Pass `children`
 * to override the label while keeping the status styling.
 *
 * @example
 *   <Chip status="rendering" />
 *   <Chip status="ready">Ready · F1</Chip>
 */
export type ChipStatus = "ready" | "rendering" | "queued";

export interface ChipProps {
  /** Status driving color + default content. */
  status: ChipStatus;
  /** Optional label override; defaults to the prototype's per-status text. */
  children?: ReactNode;
}

/** Maps the semantic status to the prototype's `.cc-chip` modifier class. */
const STATUS_MODIFIER: Record<ChipStatus, string> = {
  ready: "cc-chip--done",
  rendering: "cc-chip--run",
  queued: "cc-chip--queue",
};

export function Chip({ status, children }: ChipProps): React.JSX.Element {
  const content: ReactNode =
    children ??
    (status === "rendering" ? (
      <>
        <span className="cc-chip__spin" /> Generating
      </>
    ) : status === "ready" ? (
      <>
        <span className="cc-chip__dot" /> Ready
      </>
    ) : (
      "Queued"
    ));

  return <span className={`cc-chip ${STATUS_MODIFIER[status]}`}>{content}</span>;
}

/**
 * ChipStyles — scoped CSS for `.cc-chip`, ported verbatim from concepts.css.
 *
 * Mount once per page that renders <Chip>. The `.cc-chip__spin` ring uses the global
 * `cc-spin` keyframe (.7s) shipped in app/globals.css.
 */
export function ChipStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-chip {
        display: inline-flex; align-items: center; gap: 6px; font-family: var(--mono);
        font-size: 10.5px; font-weight: 500; padding: 4px 9px; border-radius: 999px;
        background: var(--surface-2); color: var(--text-2); border: 1px solid var(--border);
        white-space: nowrap;
      }
      .cc-chip--run { color: var(--accent-strong); background: var(--accent-soft); border-color: transparent; }
      .cc-chip--done { color: var(--accent-strong); background: var(--accent-soft); border-color: transparent; }
      .cc-chip--queue { color: var(--text-3); }
      .cc-chip__spin {
        width: 9px; height: 9px; border-radius: 50%;
        border: 1.6px solid color-mix(in oklab, var(--accent) 30%, transparent);
        border-top-color: var(--accent); animation: cc-spin .7s linear infinite;
      }
      .cc-chip__dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    `}</style>
  );
}
