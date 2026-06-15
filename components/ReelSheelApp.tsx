"use client";

/**
 * ReelSheelApp — the top-level app: header nav + the active tab view.
 *
 * Ported from cc-imagegen.jsx `App` (:781–822). Owns the active tab and the shared Editing clip
 * list, so a video "Send" from Studio lands as a new clip in Editing (and bumps the nav badge).
 * Local state only — the live Supabase pipeline is re-wired in a later pass.
 */

import { type AppTab, StudioHeader } from "@/components/StudioHeader";
import { EditingView } from "@/components/editing/EditingView";
import type { EditClip } from "@/components/editing/types";
import { LibraryView } from "@/components/library/LibraryView";
import { StudioView } from "@/components/studio/StudioView";
import { useState } from "react";

/** Seed clips so Editing has a timeline to demonstrate before anything is sent from Studio. */
const SEED_CLIPS: EditClip[] = [
  { id: "c1", scene: 1, hue: 30, durationSeconds: 6, trimIn: 0, trimOut: 6 },
  { id: "c2", scene: 2, hue: 58, durationSeconds: 7, trimIn: 0.5, trimOut: 6.5 },
  { id: "c4", scene: 4, hue: 150, durationSeconds: 5, trimIn: 0, trimOut: 5 },
];

export function ReelSheelApp() {
  const [activeTab, setActiveTab] = useState<AppTab>("studio");
  const [editClips, setEditClips] = useState<EditClip[]>(SEED_CLIPS);

  const sendToEditing = (clip: EditClip) => setEditClips((current) => [...current, clip]);

  return (
    <>
      <StudioHeader activeTab={activeTab} onTabChange={setActiveTab} editClipCount={editClips.length} />
      {activeTab === "library" && <LibraryView />}
      {activeTab === "studio" && <StudioView onSendToEditing={sendToEditing} />}
      {activeTab === "editing" && <EditingView clips={editClips} setClips={setEditClips} />}
    </>
  );
}
