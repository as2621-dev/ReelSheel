"use client";

/**
 * LibraryRail — the shared "saved images" rail (Characters + Scenes).
 *
 * Ported from cc-imagegen.jsx `LibraryRail` (:73–112) + the `LIBRARY` seed (:66–69). Used two
 * ways: open + 300px in the Library tab, and collapsible + 264px on the left of the Studio.
 * When collapsed it shrinks to a 52px rail with a single "open library" button.
 */

import { GI, Plate } from "@/components/studio/visuals";

interface LibraryItem {
  id: string;
  name: string;
  hue: number;
}

/** Shared saved-image library — characters + scenes, identical to the prototype seed. */
export const LIBRARY: { characters: LibraryItem[]; scenes: LibraryItem[] } = {
  characters: [
    { id: "c1", name: "Maya — lead", hue: 30 },
    { id: "c2", name: "Barista Theo", hue: 62 },
    { id: "c3", name: "Test Hero", hue: 175 },
  ],
  scenes: [
    { id: "s1", name: "Rainforest river", hue: 165 },
    { id: "s2", name: "Sunlit bedroom", hue: 80 },
    { id: "s3", name: "Café window", hue: 120 },
  ],
};

interface LibraryGroupProps {
  title: string;
  icon: React.ReactNode;
  items: LibraryItem[];
}

function LibraryGroup({ title, icon, items }: LibraryGroupProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
        <span
          style={{
            width: 26,
            height: 26,
            borderRadius: 7,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            display: "grid",
            placeItems: "center",
            color: "var(--text-2)",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          {icon}
        </span>
        <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: "-.01em" }}>{title}</span>
        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--text-3)", marginLeft: "auto" }}>
          {items.length}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {items.map((item) => (
          <div key={item.id} style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div
              style={{
                position: "relative",
                aspectRatio: "1",
                borderRadius: 12,
                border: "1px solid var(--border)",
                boxShadow: "var(--shadow-sm)",
                overflow: "hidden",
                cursor: "grab",
              }}
            >
              <Plate hue={item.hue} radius={12} />
            </div>
            <span
              title={item.name}
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: "var(--text)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {item.name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface LibraryRailProps {
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
  width?: number;
  bg?: string;
}

export function LibraryRail({
  collapsible = false,
  open = true,
  onToggle,
  width = 300,
  bg = "var(--bg-2)",
}: LibraryRailProps) {
  if (collapsible && !open) {
    return (
      <aside
        style={{
          width: 52,
          flex: "none",
          borderRight: "1px solid var(--border)",
          background: "var(--surface)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingTop: 14,
        }}
      >
        <button
          type="button"
          onClick={onToggle}
          title="Open library"
          style={{
            width: 32,
            height: 32,
            borderRadius: 9,
            border: "1px solid var(--border)",
            background: "var(--accent-soft)",
            color: "var(--accent-strong)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <GI.books width={16} />
        </button>
      </aside>
    );
  }

  return (
    <aside
      style={{
        width,
        flex: "none",
        borderRight: "1px solid var(--border)",
        background: bg,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <div
        style={{
          height: 52,
          flex: "none",
          display: "flex",
          alignItems: "center",
          gap: 9,
          padding: "0 16px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: "-.01em" }}>Library</span>
        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--text-3)" }}>saved images</span>
        {collapsible && (
          <button
            type="button"
            onClick={onToggle}
            title="Close library"
            style={{
              marginLeft: "auto",
              width: 28,
              height: 28,
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--bg-2)",
              color: "var(--text-2)",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            <GI.chevR width={14} style={{ transform: "rotate(180deg)" }} />
          </button>
        )}
      </div>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: "18px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 22,
        }}
      >
        <LibraryGroup title="Characters" icon={<GI.user width={14} />} items={LIBRARY.characters} />
        <div style={{ height: 1, background: "var(--border)" }} />
        <LibraryGroup title="Scenes" icon={<GI.scene width={14} />} items={LIBRARY.scenes} />
      </div>
    </aside>
  );
}
