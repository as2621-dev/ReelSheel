"use client";

/**
 * StudioHeader — the 56px top bar with brand + the Library/Studio/Editing nav.
 *
 * Ported from cc-imagegen.jsx `App` header + `NavBtn` (:781–815). Brand mark + wordmark on the
 * left, three nav buttons (Editing carries a live clip-count badge), and a right-aligned meta
 * string that changes per tab. Nav state is owned by the parent (ReelSheelApp).
 */

import { GI } from "@/components/studio/visuals";
import type { ReactNode } from "react";

export type AppTab = "library" | "studio" | "editing";

interface NavButtonProps {
  id: AppTab;
  icon: ReactNode;
  label: string;
  badge?: number | null;
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

function NavButton({ id, icon, label, badge, activeTab, onSelect }: NavButtonProps) {
  const on = activeTab === id;
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "7px 13px",
        borderRadius: 9,
        border: "none",
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: 13,
        fontWeight: on ? 700 : 600,
        background: on ? "var(--accent-soft)" : "transparent",
        color: on ? "var(--accent-strong)" : "var(--text-3)",
      }}
    >
      {icon} {label}
      {badge ? (
        <span
          style={{
            minWidth: 16,
            height: 16,
            padding: "0 4px",
            borderRadius: 999,
            background: on ? "var(--accent)" : "var(--surface-3)",
            color: on ? "#fff" : "var(--text-2)",
            fontFamily: "var(--mono)",
            fontSize: 9.5,
            fontWeight: 700,
            display: "grid",
            placeItems: "center",
          }}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}

interface StudioHeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  editClipCount: number;
}

export function StudioHeader({ activeTab, onTabChange, editClipCount }: StudioHeaderProps) {
  return (
    <header
      style={{
        height: 56,
        flex: "none",
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "0 18px",
        borderBottom: "1px solid var(--border)",
        background: "var(--surface)",
      }}
    >
      <div className="cc-mark">
        <GI.film />
      </div>
      <span className="cc-wordmark">ReelSheel</span>
      <span style={{ width: 1, height: 22, background: "var(--border)", margin: "0 6px" }} />
      <nav style={{ display: "flex", gap: 3 }}>
        <NavButton
          id="library"
          icon={<GI.books width={15} />}
          label="Library"
          activeTab={activeTab}
          onSelect={onTabChange}
        />
        <NavButton
          id="studio"
          icon={<GI.grid width={15} />}
          label="Studio"
          activeTab={activeTab}
          onSelect={onTabChange}
        />
        <NavButton
          id="editing"
          icon={<GI.scissors width={15} />}
          label="Editing"
          badge={editClipCount || null}
          activeTab={activeTab}
          onSelect={onTabChange}
        />
      </nav>
      <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--text-3)" }}>
          {activeTab === "library" ? "shared across projects" : "Cozy Autumn Barista · 30s · 9:16"}
        </span>
      </span>
    </header>
  );
}
