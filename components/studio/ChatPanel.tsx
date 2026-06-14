"use client";

import Composer from "@/components/studio/Composer";
import { useStudioState } from "@/lib/studio/useStudioState";

/**
 * ChatPanel — the 348px middle column (`--bg-2`, right border).
 *
 * Two regions (reference/design-language.md "Chat panel", ported from cc-studio.jsx):
 * - **Conversation** (flex:1, scrolls): a "Conversation" title + plain-text message bubbles.
 *   `me` bubbles are right-aligned `--accent-soft`; `ai` bubbles are left-aligned `--surface`
 *   with a border and a 4px top-left radius. No status/progress bars (settled in chat3).
 * - **Composer** (bottom): mounted here as `<Composer />`; Sub-phase 2 fills that stub.
 *
 * Messages come from `useStudioState`. Bubble styling is scoped CSS (`.cc-msg` / `.cc-bubble`)
 * mounted via {@link ChatPanelStyles}, matching the Phase 1 primitives' `<style>`-tag convention.
 *
 * @example
 *   <ChatPanel />
 */
export function ChatPanel(): React.JSX.Element {
  const messages = useStudioState((state) => state.messages);

  return (
    <aside
      style={{
        width: 348,
        flex: "none",
        borderRight: "1px solid var(--border)",
        background: "var(--bg-2)",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      {/* conversation — plain chat, scrolls */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: "16px 16px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 2 }}>Conversation</div>
        {messages.map((message) => (
          <div key={message.message_id} className={`cc-msg ${message.message_role}`}>
            <div className="cc-bubble">{message.message_text}</div>
          </div>
        ))}
      </div>

      {/* composer — Sub-phase 2 fills this stub */}
      <Composer />
    </aside>
  );
}

/**
 * ChatPanelStyles — scoped CSS for the chat bubbles, ported verbatim from concepts.css
 * (`.cc-msg` / `.cc-bubble`). Mount once per page that renders <ChatPanel>.
 */
export function ChatPanelStyles(): React.JSX.Element {
  return (
    <style>{`
      .cc-msg { display: flex; gap: 10px; max-width: 100%; }
      .cc-msg.me { justify-content: flex-end; }
      .cc-bubble { font-size: 13.5px; line-height: 1.55; padding: 10px 13px; border-radius: 13px; max-width: 84%; }
      .cc-msg.ai .cc-bubble {
        background: var(--surface); border: 1px solid var(--border);
        border-top-left-radius: 4px; color: var(--text);
      }
      .cc-msg.me .cc-bubble {
        background: var(--accent-soft);
        border: 1px solid color-mix(in oklab, var(--accent) 24%, transparent);
        border-top-right-radius: 4px; color: var(--text);
      }
    `}</style>
  );
}
