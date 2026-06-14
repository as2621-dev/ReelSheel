import { create } from "zustand";

/**
 * useStudioState — the single shared source of truth for the ReelSheel Studio (Phase 3).
 *
 * Holds the reel configuration (`clipCount`, `reelLen`), the project list + active project,
 * and the mock conversation. Sub-phase 2 (Composer) writes `clipCount` / `reelLen`; sub-phases
 * 3 (FrameColumns) and 4 (VideoEditor) read them to reshape the pipeline (N frame columns +
 * N editor clips, durations = `reelSec / clipCount`).
 *
 * All state lives here so the composer, the frame columns, and the editor stay in lockstep
 * without prop-drilling through `StudioLayout`. Mock-only for Phase 3 — Phase 4 swaps the
 * project/message data for Supabase + Realtime.
 *
 * @example
 *   const clipCount = useStudioState((state) => state.clipCount);
 *   const setClipCount = useStudioState((state) => state.setClipCount);
 *   setClipCount(6); // rebuilds columns + editor clips to 6
 */

/** A reel-length option string as shown in the composer dropdown (e.g. "60s"). */
export type ReelLength = "10s" | "15s" | "20s" | "30s" | "45s" | "60s";

/** Allowed clip counts — drives the number of frame columns and editor clips (1:1). */
export type ClipCount = 2 | 3 | 4 | 5 | 6;

/** A single project in the collapsible projects rail. */
export interface StudioProject {
  /** Stable unique identifier (used as React key + active-project pointer). */
  project_id: string;
  /** Human-readable project name shown in the rail. */
  project_name: string;
}

/** The author of a conversation message. */
export type MessageRole = "me" | "ai";

/** A single chat bubble in the conversation panel. */
export interface StudioMessage {
  /** Stable unique identifier (used as React key). */
  message_id: string;
  /** Who sent it — `me` renders right-aligned accent, `ai` left-aligned surface. */
  message_role: MessageRole;
  /** Plain-text body (no status/progress bars — settled in the chat3 design pass). */
  message_text: string;
}

/** The full Studio state shape plus its mutating actions. */
export interface StudioState {
  /** Number of clips → number of frame columns + editor clips (default 4). */
  clipCount: ClipCount;
  /** Total reel length string (default "60s"); per-clip duration = parsed seconds / clipCount. */
  reelLen: ReelLength;
  /** Mock project list shown in the rail. */
  projects: StudioProject[];
  /** `project_id` of the currently active project. */
  activeProjectId: string;
  /** Mock conversation bubbles shown in the chat panel. */
  messages: StudioMessage[];

  /** Set the clip count (rebuilds the pipeline to N columns / N clips). */
  setClipCount: (nextClipCount: ClipCount) => void;
  /** Set the reel length (recomputes per-clip durations + the ruler). */
  setReelLen: (nextReelLen: ReelLength) => void;
  /** Make a project active by its id. */
  setActiveProject: (nextProjectId: string) => void;
  /** Append a new project and make it active; returns nothing (mock-only for Phase 3). */
  addProject: (projectName: string) => void;
  /** Append a message to the conversation (used when chat→script lands in M1). */
  addMessage: (message: Omit<StudioMessage, "message_id">) => void;
}

/** Default project list — lifted from the prototype's `projects` array (cc-studio.jsx). */
const DEFAULT_PROJECTS: StudioProject[] = [
  { project_id: "proj-cozy-autumn-barista", project_name: "Cozy autumn barista" },
  { project_id: "proj-midnight-ramen-counter", project_name: "Midnight ramen counter" },
  { project_id: "proj-coastal-sunrise-run", project_name: "Coastal sunrise run" },
  { project_id: "proj-neon-arcade-nights", project_name: "Neon arcade nights" },
  { project_id: "proj-slow-morning-pour-over", project_name: "Slow morning pour-over" },
  { project_id: "proj-city-rain-warm-window", project_name: "City rain, warm window" },
];

/** Default mock conversation — ported from the prototype's `.cc-msg` bubbles (cc-studio.jsx). */
const DEFAULT_MESSAGES: StudioMessage[] = [
  {
    message_id: "msg-1",
    message_role: "me",
    message_text: "a day in the life of a cozy autumn coffee shop barista — warm, cinematic, unhurried",
  },
  {
    message_id: "msg-2",
    message_role: "ai",
    message_text: "Here's a 60s script — a hook, a build, the payoff, and a soft end card.",
  },
  {
    message_id: "msg-3",
    message_role: "me",
    message_text: "Love it. Make the lighting warmer and keep it unhurried.",
  },
  {
    message_id: "msg-4",
    message_role: "ai",
    message_text:
      "Done — warmer grade across every shot. The storyboard's on the right; tweak any prompt or drag references onto a frame.",
  },
];

/**
 * Generate a stable-ish id for client-created entities (projects / messages).
 *
 * Mock-only — Phase 4 replaces these with database-issued ids. Uses `crypto.randomUUID`
 * when available, falling back to a timestamp+random suffix for non-secure contexts.
 */
function generateClientId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const useStudioState = create<StudioState>((set) => ({
  clipCount: 4,
  reelLen: "60s",
  projects: DEFAULT_PROJECTS,
  activeProjectId: DEFAULT_PROJECTS[0].project_id,
  messages: DEFAULT_MESSAGES,

  setClipCount: (nextClipCount) => set({ clipCount: nextClipCount }),
  setReelLen: (nextReelLen) => set({ reelLen: nextReelLen }),
  setActiveProject: (nextProjectId) => set({ activeProjectId: nextProjectId }),
  addProject: (projectName) =>
    set((state) => {
      const newProject: StudioProject = {
        project_id: generateClientId("proj"),
        project_name: projectName,
      };
      return {
        projects: [...state.projects, newProject],
        activeProjectId: newProject.project_id,
      };
    }),
  addMessage: (message) =>
    set((state) => ({
      messages: [...state.messages, { ...message, message_id: generateClientId("msg") }],
    })),
}));
