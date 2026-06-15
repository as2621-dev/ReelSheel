"use client";

/**
 * ConversationPanel — the shared "Conversation" column used by both Studio and Editing.
 *
 * Ported from cc-imagegen.jsx `ChatPanel` (:147–168): a fixed-width column with a header,
 * scrolling message bubbles (`cc-msg me/ai` + `cc-bubble`) and a composer (`cc-composer`).
 * This faithful pass renders mock messages only — the composer is non-wired (visual parity).
 */

import { GI } from "@/components/studio/visuals";
import type { ReactNode } from "react";

/** A single conversation bubble. `who` drives alignment/colour; `full` makes the bubble full-width. */
export interface ConversationMessageItem {
  who: "me" | "ai";
  node: ReactNode;
  full?: boolean;
}

interface ConversationPanelProps {
  messages: ConversationMessageItem[];
  placeholder: string;
}

export function ConversationPanel({ messages, placeholder }: ConversationPanelProps) {
  return (
    <aside
      style={{
        width: 340,
        flex: "none",
        borderRight: "1px solid var(--border)",
        background: "var(--bg-2)",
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
        <span style={{ fontSize: 13.5, fontWeight: 800, letterSpacing: "-.01em" }}>Conversation</span>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: "16px 16px 14px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {messages.map((message, messageIndex) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static seed conversation, never reordered
          <div key={messageIndex} className={`cc-msg ${message.who}`}>
            <div className="cc-bubble" style={message.full ? { width: "100%" } : undefined}>
              {message.node}
            </div>
          </div>
        ))}
      </div>

      <div style={{ padding: 14, borderTop: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="cc-composer">
          <button
            type="button"
            title="Add reference from library"
            style={{
              width: 32,
              height: 32,
              flex: "none",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface-2)",
              color: "var(--text-2)",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              alignSelf: "flex-end",
            }}
          >
            <GI.plus width={16} />
          </button>
          <textarea
            className="cc-input"
            rows={1}
            placeholder={placeholder}
            spellCheck={false}
            style={{ fontFamily: "inherit" }}
          />
          <button type="button" className="cc-send" title="Send">
            <GI.send2 width={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
