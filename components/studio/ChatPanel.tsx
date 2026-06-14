"use client";

import { useEffect, useState } from "react";
import Composer from "@/components/studio/Composer";
import type { ConversationMessage } from "@/lib/data/messages";
import { logger } from "@/lib/logger";
import { buildStudioSnapshot } from "@/lib/studio/snapshot";
import { useProjectPipeline } from "@/lib/studio/useProjectPipeline";
import { parseReelLenToSeconds, useStudioState } from "@/lib/studio/useStudioState";

/**
 * ChatPanel — the 348px middle column (`--bg-2`, right border).
 *
 * Two regions (reference/design-language.md "Chat panel", ported from cc-studio.jsx):
 * - **Conversation** (flex:1, scrolls): a "Conversation" title + plain-text message bubbles
 *   loaded from Supabase for the active project, plus a send row at the bottom.
 *   `me` bubbles are right-aligned `--accent-soft`; `ai` bubbles are left-aligned `--surface`
 *   with a border and a 4px top-left radius. No status/progress bars (settled in chat3).
 * - **Composer** (bottom): mounted here as `<Composer />`.
 *
 * Phase 4 wiring (Rule 3 — surgical, styling untouched): on mount / active-project switch we
 * `GET /api/chat?projectId=…` and hydrate `useStudioState` via `setMessagesFromDb`; sending a
 * line `POST`s `/api/chat`, which persists the user turn + Claude's reply, then re-loads.
 *
 * @example
 *   <ChatPanel />
 */

/** A project id only hits the API once it's a real Supabase uuid (mock rail ids are not). */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ChatPanel(): React.JSX.Element {
  const messages = useStudioState((state) => state.messages);
  const activeProjectId = useStudioState((state) => state.activeProjectId);
  const setMessagesFromDb = useStudioState((state) => state.setMessagesFromDb);
  // Reason (Phase 5 SP3): the chat "sees the screen" by serializing the SAME state the right
  // panel renders from (useStudioState + useProjectPipeline) into a typed snapshot at
  // send-time — never the DOM / a screenshot (phase Design invariant).
  const clipCount = useStudioState((state) => state.clipCount);
  const reelLen = useStudioState((state) => state.reelLen);
  const scenes = useStudioState((state) => state.scenes);
  const selection = useStudioState((state) => state.selection);
  const { frames, clips } = useProjectPipeline();

  const [draftText, setDraftText] = useState("");
  const [isSending, setIsSending] = useState(false);

  const isRealProject = UUID_PATTERN.test(activeProjectId);

  // Reason: hydrate the conversation from Supabase whenever the active project changes, so
  // reopening a project reloads its persisted messages (Phase 4 DoD).
  useEffect(() => {
    if (!isRealProject) {
      setMessagesFromDb([]);
      return;
    }

    let isStillMounted = true;
    async function loadMessages(): Promise<void> {
      try {
        const response = await fetch(`/api/chat?projectId=${activeProjectId}`, {
          method: "GET",
        });
        if (!response.ok) {
          logger.error("chat_panel_load_failed", {
            projectId: activeProjectId,
            status: response.status,
            fix_suggestion: "Confirm the session and that the project is owned by the caller.",
          });
          return;
        }
        const payload = (await response.json()) as { messages: ConversationMessage[] };
        if (isStillMounted) {
          setMessagesFromDb(payload.messages);
        }
      } catch (loadError) {
        logger.error("chat_panel_load_threw", {
          projectId: activeProjectId,
          error_message: loadError instanceof Error ? loadError.message : "unknown error",
          fix_suggestion: "Check the /api/chat GET handler and network connectivity.",
        });
      }
    }

    void loadMessages();
    return () => {
      isStillMounted = false;
    };
  }, [activeProjectId, isRealProject, setMessagesFromDb]);

  async function sendMessage(): Promise<void> {
    const trimmedText = draftText.trim();
    if (!trimmedText || isSending || !isRealProject) {
      return;
    }

    setIsSending(true);
    try {
      // Reason: build the live snapshot from current state at send-time so the reply is
      // grounded in exactly what the user is looking at right now. `reelLen` ("60s") is parsed
      // to `reelSec` (60) here since the serializer takes seconds (SP1 handoff). The serializer
      // is pure — it only projects already-loaded state, no fetch / DOM read.
      const snapshot = buildStudioSnapshot({
        activeProjectId,
        reelSec: parseReelLenToSeconds(reelLen),
        clipCount,
        selection,
        scenes,
        frames,
        clips,
      });

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: activeProjectId, body: trimmedText, snapshot }),
      });
      if (!response.ok) {
        logger.error("chat_panel_send_failed", {
          projectId: activeProjectId,
          status: response.status,
          fix_suggestion: "Confirm the session, the project ownership, and Claude SDK auth.",
        });
        return;
      }
      setDraftText("");

      // Reason: re-load so both the persisted user turn and the assistant reply render in
      // one pass, matching the DB ordering (no optimistic divergence to reconcile).
      const reloadResponse = await fetch(`/api/chat?projectId=${activeProjectId}`, {
        method: "GET",
      });
      if (reloadResponse.ok) {
        const payload = (await reloadResponse.json()) as { messages: ConversationMessage[] };
        setMessagesFromDb(payload.messages);
      }
    } catch (sendError) {
      logger.error("chat_panel_send_threw", {
        projectId: activeProjectId,
        error_message: sendError instanceof Error ? sendError.message : "unknown error",
        fix_suggestion: "Check the /api/chat POST handler and network connectivity.",
      });
    } finally {
      setIsSending(false);
    }
  }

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

      {/* send row — wires the real chat (POST /api/chat); styling matches the panel tokens */}
      <div
        style={{
          display: "flex",
          gap: 8,
          padding: "0 16px 12px",
          alignItems: "center",
        }}
      >
        <input
          type="text"
          value={draftText}
          placeholder={isRealProject ? "Message the AI…" : "Create a project to start chatting"}
          disabled={!isRealProject || isSending}
          spellCheck={false}
          onChange={(changeEvent) => setDraftText(changeEvent.target.value)}
          onKeyDown={(keyEvent) => {
            if (keyEvent.key === "Enter" && !keyEvent.shiftKey) {
              keyEvent.preventDefault();
              void sendMessage();
            }
          }}
          style={{
            flex: 1,
            boxSizing: "border-box",
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--surface)",
            padding: "8px 11px",
            fontSize: 13.5,
            fontFamily: "inherit",
            color: "var(--text)",
            outline: "none",
          }}
        />
        <button
          type="button"
          aria-label="Send message"
          disabled={!isRealProject || isSending || draftText.trim().length === 0}
          onClick={() => void sendMessage()}
          style={{
            flex: "none",
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--accent-soft)",
            color: "var(--text)",
            padding: "8px 12px",
            fontSize: 13,
            fontWeight: 700,
            cursor: isRealProject && !isSending ? "pointer" : "default",
          }}
        >
          {isSending ? "…" : "Send"}
        </button>
      </div>

      {/* composer — reference library + reel-config controls + Generate (SP3 wires Generate) */}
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
