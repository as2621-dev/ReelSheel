"use client";

/**
 * EditingView — the Editing tab: shared Conversation + the EditingStage + the PublishModal.
 * Ported from cc-imagegen.jsx `Editing` (:762–778). The clip list is owned by the parent
 * (ReelSheelApp) so videos sent from Studio land here.
 */

import { EditingStage } from "@/components/editing/EditingStage";
import { PublishModal } from "@/components/editing/PublishModal";
import type { EditClip } from "@/components/editing/types";
import { type ConversationMessageItem, ConversationPanel } from "@/components/studio/ConversationPanel";
import { useState } from "react";

const editingMessages: ConversationMessageItem[] = [
  { who: "me", node: "Pull the clips together — tighten the opening and keep the pour front and centre." },
  {
    who: "ai",
    node: "I lined up your clips on the timeline. Drag to reorder, pull the handles in to cut, then hit play to preview the final cut.",
  },
  { who: "me", node: "Give a beat of breathing room before the end card." },
  {
    who: "ai",
    node: "Done — the closing clip holds a moment longer before the logo. When it's ready, hit Publish to post everywhere at once.",
  },
];

interface EditingViewProps {
  clips: EditClip[];
  setClips: (updater: (clips: EditClip[]) => EditClip[]) => void;
}

export function EditingView({ clips, setClips }: EditingViewProps) {
  const [publishing, setPublishing] = useState(false);
  const previewClip = clips[0] ?? { hue: 150 };

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, position: "relative" }}>
      <ConversationPanel messages={editingMessages} placeholder="Tell me how to cut it…" />
      <EditingStage clips={clips} setClips={setClips} onPublish={() => setPublishing(true)} />
      {publishing && <PublishModal clip={previewClip} onClose={() => setPublishing(false)} />}
    </div>
  );
}
