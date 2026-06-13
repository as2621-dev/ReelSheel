"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "@/lib/icons";

/**
 * MiniDropdown — the composer's compact selector (reel length / clip count),
 * per reference/design-language.md "MiniDropdown": a pill button (icon + value + chevron)
 * whose options popover opens **upward** (it sits at the panel bottom), with an
 * `--accent-soft` highlight on the selected value.
 *
 * Controlled component: pass `value` + `onChange`. Options are value strings; `renderOption`
 * lets callers format display text (e.g. "2 clips") while keeping a bare value.
 *
 * @example
 *   <MiniDropdown
 *     icon={<Icon.layers />}
 *     value={clipCount}
 *     options={["2", "3", "4", "5", "6"]}
 *     renderOption={(v) => `${v} clips`}
 *     onChange={setClipCount}
 *   />
 */
export interface MiniDropdownProps {
  /** Leading icon for the pill (e.g. clock or clips glyph). */
  icon?: ReactNode;
  /** Currently selected value. */
  value: string;
  /** Selectable values. */
  options: readonly string[];
  /** Fired with the chosen value when an option is picked. */
  onChange: (nextValue: string) => void;
  /** Formats a value for display in both the pill and the popover; defaults to identity. */
  renderOption?: (optionValue: string) => ReactNode;
}

export function MiniDropdown({
  icon,
  value,
  options,
  onChange,
  renderOption = (optionValue) => optionValue,
}: MiniDropdownProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Reason: close the popover when clicking outside, matching native-select dismissal.
  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(pointerEvent: MouseEvent): void {
      if (rootRef.current && !rootRef.current.contains(pointerEvent.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isOpen]);

  return (
    <div className="cc-mini" ref={rootRef}>
      <button
        type="button"
        className="cc-mini__pill"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        {icon && <span className="cc-mini__icon">{icon}</span>}
        <span className="cc-mini__value">{renderOption(value)}</span>
        <span className={`cc-mini__chev ${isOpen ? "cc-mini__chev--open" : ""}`}>
          <Icon.chevR />
        </span>
      </button>
      {isOpen && (
        <div className="cc-mini__menu">
          {options.map((optionValue) => (
            <button
              key={optionValue}
              type="button"
              aria-current={optionValue === value}
              className={`cc-mini__opt ${optionValue === value ? "cc-mini__opt--active" : ""}`}
              onClick={() => {
                onChange(optionValue);
                setIsOpen(false);
              }}
            >
              {renderOption(optionValue)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * MiniDropdownStyles — scoped CSS for `.cc-mini`. Mount once per page.
 *
 * The menu is absolutely positioned with `bottom: calc(100% + 6px)` so it opens upward
 * (design-language: "opening upward — it sits at panel bottom"). The chevron points right
 * by default (`Icon.chevR`) and rotates −90° when open to point up.
 */
export function MiniDropdownStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-mini { position: relative; display: inline-flex; }
      .cc-mini__pill {
        display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600;
        padding: 5px 10px; border-radius: 999px; background: var(--surface-2);
        border: 1px solid var(--border); color: var(--text-2); cursor: pointer; font-family: inherit;
        white-space: nowrap; transition: background .14s, border-color .14s;
      }
      .cc-mini__pill:hover { background: var(--surface-3); }
      .cc-mini__icon svg { width: 14px; height: 14px; }
      .cc-mini__chev { display: inline-flex; transition: transform .14s; }
      .cc-mini__chev svg { width: 13px; height: 13px; }
      .cc-mini__chev--open { transform: rotate(-90deg); }
      .cc-mini__menu {
        position: absolute; bottom: calc(100% + 6px); left: 0; z-index: 20;
        min-width: 100%; display: flex; flex-direction: column; padding: 4px;
        background: var(--surface); border: 1px solid var(--border-2); border-radius: 12px;
        box-shadow: var(--shadow); gap: 1px;
      }
      .cc-mini__opt {
        display: flex; align-items: center; text-align: left; white-space: nowrap;
        font-size: 12px; font-weight: 600; padding: 7px 10px; border-radius: 8px;
        background: none; border: none; color: var(--text-2); cursor: pointer; font-family: inherit;
      }
      .cc-mini__opt:hover { background: var(--surface-2); }
      .cc-mini__opt--active { background: var(--accent-soft); color: var(--accent-strong); }
    `}</style>
  );
}
