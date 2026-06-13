import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Button — hand-rolled port of the prototype's `.cc-btn` (documents/design-handoff/concepts.css).
 *
 * Variants map 1:1 to the prototype:
 *   - `primary` → accent background, white text, accent glow.
 *   - `default` → surface background, border, primary text (the base `.cc-btn`).
 *   - `ghost`   → transparent, secondary text, hover surface.
 * `size="sm"` shrinks font/padding/icon to the `.cc-btn.sm` scale.
 *
 * Styling is inline-token-driven (raw `var(--token)`) rather than a global class, to keep
 * the port self-contained and exactly faithful to concepts.css. Hover transitions that the
 * CSS expresses (`:hover`) are applied via a scoped <style> tag keyed to the variant.
 *
 * @example
 *   <Button variant="primary"><Icon.send /> Generate</Button>
 *   <Button variant="ghost" size="sm">Cancel</Button>
 */
export type ButtonVariant = "default" | "primary" | "ghost";
export type ButtonSize = "default" | "sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual variant matching the prototype's `.cc-btn` modifiers. */
  variant?: ButtonVariant;
  /** Size scale — `sm` matches `.cc-btn.sm`. */
  size?: ButtonSize;
  /** Button content (text and/or icons). */
  children: ReactNode;
}

const BASE_CLASS = "cc-btn";

export function Button({
  variant = "default",
  size = "default",
  children,
  className,
  type = "button",
  ...buttonProps
}: ButtonProps): React.JSX.Element {
  const classes = [BASE_CLASS, `cc-btn--${variant}`, size === "sm" ? "cc-btn--sm" : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <button type={type} className={classes} {...buttonProps}>
      {children}
    </button>
  );
}

/**
 * ButtonStyles — the scoped CSS for `.cc-btn`, ported verbatim from concepts.css.
 *
 * Mount this once on any page that renders <Button>. It is a plain <style> element so
 * we keep the prototype's exact selectors (`:hover`, descendant `svg` sizing) without a
 * CSS-in-JS dependency. Values are unchanged from documents/design-handoff/concepts.css.
 */
export function ButtonStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 7px;
        font-size: 13px; font-weight: 600; line-height: 1; padding: 9px 14px;
        border-radius: 10px; border: 1px solid var(--border-2); background: var(--surface);
        color: var(--text); transition: background .14s, border-color .14s, box-shadow .14s;
        white-space: nowrap; cursor: pointer; font-family: inherit;
      }
      .cc-btn:hover { background: var(--surface-2); }
      .cc-btn svg { width: 15px; height: 15px; }
      .cc-btn--primary {
        background: var(--accent); border-color: transparent; color: #fff;
        box-shadow: 0 2px 8px -3px color-mix(in oklab, var(--accent) 60%, transparent);
      }
      .cc-btn--primary:hover { background: var(--accent-strong); }
      .cc-btn--ghost { background: transparent; border-color: transparent; color: var(--text-2); }
      .cc-btn--ghost:hover { background: var(--surface-2); color: var(--text); }
      .cc-btn--sm { font-size: 11.5px; padding: 7px 10px; gap: 5px; }
      .cc-btn--sm svg { width: 13px; height: 13px; }
    `}</style>
  );
}
