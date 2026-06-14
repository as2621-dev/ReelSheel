"use client";

import { ChatPanel, ChatPanelStyles } from "@/components/studio/ChatPanel";
import FrameColumns from "@/components/studio/FrameColumns";
import { ProjectsRail } from "@/components/studio/ProjectsRail";
import VideoEditor from "@/components/studio/VideoEditor";

/**
 * StudioLayout — the three-column Studio body inside the 1440×900 artboard (height 844).
 *
 * Composition (reference/design-language.md "Body", ported from cc-studio.jsx):
 *   1. ProjectsRail — collapsible 224↔56 rail.
 *   2. ChatPanel — 348px conversation + Composer.
 *   3. Pipeline main (flex:1, padding `20px 26px`, vertical stack gap 14):
 *      - VideoEditor (reel editor)
 *      - 1px divider
 *      - FrameColumns (the N keyframe columns)
 *
 * This file is owned solely by Phase 3 Sub-phase 1 — Sub-phases 2/3/4 fill the stub bodies
 * of Composer / FrameColumns / VideoEditor without touching this file. All shared state lives
 * in `useStudioState`; this component only wires the columns together.
 *
 * @example
 *   <StudioFrame><StudioLayout /></StudioFrame>
 */
export function StudioLayout(): React.JSX.Element {
  return (
    <div className="cc-studio-body" style={{ display: "flex", flex: 1, minHeight: 0 }}>
      <StudioLayoutStyles />
      <ChatPanelStyles />

      <ProjectsRail />
      <ChatPanel />

      {/* pipeline (main) */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: "20px 26px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <VideoEditor />
          <div style={{ height: 1, background: "var(--border)", flex: "none" }} />
          <FrameColumns />
        </div>
      </main>
    </div>
  );
}

/**
 * StudioLayoutStyles — scoped reset for the Studio body. Hides scrollbars inside the
 * static artboard (the prototype's `.cc-art ::-webkit-scrollbar { width: 0; height: 0; }`),
 * scoped to `.cc-studio-body` so it doesn't affect the rest of the app.
 */
function StudioLayoutStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-studio-body ::-webkit-scrollbar { width: 0; height: 0; }
      .cc-studio-body * { scrollbar-width: none; }
    `}</style>
  );
}
