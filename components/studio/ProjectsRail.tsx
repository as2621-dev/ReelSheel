"use client";

import { useState } from "react";
import { Icon } from "@/lib/icons";
import { createRealProject } from "@/lib/studio/createRealProject";
import { useStudioState } from "@/lib/studio/useStudioState";

/**
 * ProjectsRail — the collapsible left rail (224px open ↔ 56px collapsed, `.18s` transition).
 *
 * Anatomy (reference/design-language.md "Projects rail", ported from cc-studio.jsx):
 * - 52px header: "Projects" title (hidden when collapsed) + a collapse chevron that rotates 180°.
 * - Scrolling project list: active = `--accent-soft` bg + `--accent-strong` text + green film-icon
 *   tile; inactive = `--text-2` with a muted tile. Names truncate; scrollbars are hidden.
 * - Dashed "New project" footer button with ＋ (only shown when open).
 *
 * Projects + active selection come from `useStudioState`; the open/closed state is local UI
 * (it never reshapes the pipeline, so it does not belong in the shared store).
 *
 * @example
 *   <ProjectsRail />
 */
export function ProjectsRail(): React.JSX.Element {
  const projects = useStudioState((state) => state.projects);
  const activeProjectId = useStudioState((state) => state.activeProjectId);
  const setActiveProject = useStudioState((state) => state.setActiveProject);

  const [isOpen, setIsOpen] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Reason (Bug 3): "New project" must yield a REAL uuid project (via POST /api/projects +
  // adoptProject) so chat is enabled immediately — not a mock non-uuid rail entry. The helper
  // adopts the new project as active; on failure it logs and we leave the rail unchanged.
  async function handleNewProject(): Promise<void> {
    if (isCreating) {
      return;
    }
    setIsCreating(true);
    try {
      await createRealProject("Untitled project");
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <aside
      style={{
        width: isOpen ? 224 : 56,
        flex: "none",
        borderRight: "1px solid var(--border)",
        background: "var(--surface)",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        transition: "width .18s ease",
      }}
    >
      {/* header row — title + collapse chevron */}
      <div
        style={{
          height: 52,
          flex: "none",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: isOpen ? "0 10px 0 16px" : 0,
          justifyContent: isOpen ? "flex-start" : "center",
          borderBottom: "1px solid var(--border)",
        }}
      >
        {isOpen && (
          <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "-.01em", flex: 1 }}>Projects</span>
        )}
        <button
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          title={isOpen ? "Collapse" : "Expand"}
          style={{
            width: 30,
            height: 30,
            flex: "none",
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--bg-2)",
            color: "var(--text-2)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <Icon.chevR
            width={15}
            style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform .18s" }}
          />
        </button>
      </div>

      {/* scrolling project list */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: isOpen ? "8px 8px" : "8px 0",
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        {projects.map((project) => {
          const isActive = project.project_id === activeProjectId;
          return (
            <button
              key={project.project_id}
              type="button"
              onClick={() => setActiveProject(project.project_id)}
              title={project.project_name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                width: "100%",
                boxSizing: "border-box",
                padding: isOpen ? "9px 10px" : "9px 0",
                justifyContent: isOpen ? "flex-start" : "center",
                borderRadius: 9,
                border: "none",
                cursor: "pointer",
                textAlign: "left",
                background: isActive ? "var(--accent-soft)" : "transparent",
                color: isActive ? "var(--accent-strong)" : "var(--text-2)",
              }}
            >
              <span
                style={{
                  width: 26,
                  height: 26,
                  flex: "none",
                  borderRadius: 7,
                  display: "grid",
                  placeItems: "center",
                  background: isActive ? "var(--accent)" : "var(--bg-2)",
                  color: isActive ? "#fff" : "var(--text-3)",
                }}
              >
                <Icon.film width={14} />
              </span>
              {isOpen && (
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 12.5,
                    fontWeight: isActive ? 700 : 600,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {project.project_name}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* footer — dashed "New project" button (open only) */}
      {isOpen && (
        <div style={{ flex: "none", padding: 8, borderTop: "1px solid var(--border)" }}>
          <button
            type="button"
            disabled={isCreating}
            onClick={() => void handleNewProject()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              width: "100%",
              boxSizing: "border-box",
              padding: "9px 10px",
              borderRadius: 9,
              border: "1px dashed var(--border-2)",
              background: "var(--surface)",
              color: "var(--text-2)",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: isCreating ? "default" : "pointer",
              opacity: isCreating ? 0.6 : 1,
            }}
          >
            <PlusGlyph /> {isCreating ? "Creating…" : "New project"}
          </button>
        </div>
      )}
    </aside>
  );
}

/**
 * PlusGlyph — the ＋ icon used on the "New project" button.
 * Ported from the prototype's local `EIcon.plus` (cc-studio.jsx); the shared icon set has no plus.
 */
function PlusGlyph(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ width: 15, height: 15 }}
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
