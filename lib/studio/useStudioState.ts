import { create } from "zustand";
import type { ConversationMessage } from "@/lib/data/messages";
import type { Scene } from "@/lib/data/scenes";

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

/** Which Studio panel the user is focused on — mirrors `StudioPanel` in `snapshot.ts`. */
export type StudioPanelName = "chat" | "frames" | "editor";

/**
 * The user's current on-screen selection, lifted into the store so the chat snapshot
 * (Phase 5 SP3) can read it without the panels prop-drilling. Any field may be `null`
 * (nothing selected). Indices are 1-based slot indices (`1..clipCount`).
 *
 * NOTE (Phase 5 SP3 follow-up): the frame/editor panels still hold their own local
 * selection; fully lifting their clicks into these setters is out of SP3's file scope.
 * Until that wiring lands the selection stays at its safe empty default, which the
 * snapshot's nullable selection fields handle gracefully (graceful-degrade path).
 */
export interface StudioSelectionState {
  /** The focused panel, or `null` if unfocused / unknown. */
  activePanel: StudioPanelName | null;
  /** 1-based index of the selected scene, or `null`. */
  selectedSceneIndex: number | null;
  /** 1-based index of the selected frame/keyframe, or `null`. */
  selectedFrameIndex: number | null;
  /** 1-based index of the selected clip, or `null`. */
  selectedClipIndex: number | null;
}

/** The safe empty selection — nothing focused, no slot selected (SP3 default). */
const EMPTY_SELECTION: StudioSelectionState = {
  activePanel: null,
  selectedSceneIndex: null,
  selectedFrameIndex: null,
  selectedClipIndex: null,
};

/**
 * Parse a reel-length label (`"60s"`) to its integer seconds (`60`).
 *
 * Deterministic transform (CLAUDE.md Rule 5 — code answers anything deterministic). Used by
 * the chat snapshot builder (SP3) since `buildStudioSnapshot` takes `reelSec: number` while
 * the store holds the label string. Falls back to `60` for an unparseable label rather than
 * leaking `NaN` into the snapshot.
 *
 * @param reelLen The reel-length label as stored (e.g. `"30s"`).
 * @returns The reel length in seconds (e.g. `30`); `60` when the label cannot be parsed.
 *
 * @example
 *   parseReelLenToSeconds("45s"); // 45
 */
export function parseReelLenToSeconds(reelLen: ReelLength): number {
  const parsed = Number.parseInt(reelLen, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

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
  /**
   * Generated scenes for the active project (Phase 4 SP3), loaded from `POST /api/generate`.
   * One per clip slot (`sceneIndex` 1..clipCount). SP4 binds the frame columns to the real
   * pipeline rows; this surfaces the AI-authored scene briefs immediately after Generate.
   */
  scenes: Scene[];
  /**
   * The user's current on-screen selection (Phase 5 SP3). Read by the chat snapshot builder
   * so a prompt like "the scene I'm looking at" is grounded in the focused slot. Defaults to
   * the safe empty selection; setters below let the panels lift their selection into the
   * store (full panel wiring is an SP3 follow-up — see `StudioSelectionState`).
   */
  selection: StudioSelectionState;

  /** Set the clip count (rebuilds the pipeline to N columns / N clips). */
  setClipCount: (nextClipCount: ClipCount) => void;
  /** Set the reel length (recomputes per-clip durations + the ruler). */
  setReelLen: (nextReelLen: ReelLength) => void;
  /** Make a project active by its id. */
  setActiveProject: (nextProjectId: string) => void;
  /** Append a new project and make it active; returns nothing (mock-only for Phase 3). */
  addProject: (projectName: string) => void;
  /**
   * Adopt a real Supabase project (Phase 4 SP3): insert it into the rail with its DB-issued
   * uuid and make it active. Used when Generate bootstraps a real project because the active
   * project id is still a mock (non-uuid) rail entry. Idempotent on id — re-adopting an
   * already-present project just re-activates it.
   */
  adoptProject: (realProjectId: string, projectName: string) => void;
  /** Append a message to the conversation (used when chat→script lands in M1). */
  addMessage: (message: Omit<StudioMessage, "message_id">) => void;
  /**
   * Replace the conversation with messages loaded from Supabase (Phase 4).
   *
   * Maps each DB row's `role`/`body` onto the UI's `message_role`/`message_text` contract
   * (`user` → `me`, `assistant` → `ai`) so the chat panel renders real persisted turns
   * without changing the `StudioMessage` shape the rest of the studio depends on.
   */
  setMessagesFromDb: (dbMessages: ConversationMessage[]) => void;
  /** Replace the active project's scenes with the set returned by `POST /api/generate`. */
  setScenes: (nextScenes: Scene[]) => void;
  /**
   * Replace the current selection (Phase 5 SP3). Merges over the existing selection so a
   * panel can set just the field it owns (e.g. `{ activePanel: "frames", selectedFrameIndex: 3 }`)
   * without clobbering the others.
   */
  setSelection: (nextSelection: Partial<StudioSelectionState>) => void;
  /** Reset the selection to the safe empty default (no panel/slot focused). */
  clearSelection: () => void;
}

/** Map a DB conversation role to the UI bubble role (`user` → `me`, `assistant` → `ai`). */
function mapDbRoleToMessageRole(dbRole: ConversationMessage["role"]): MessageRole {
  return dbRole === "user" ? "me" : "ai";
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
  // Reason: messages are now loaded from Supabase per active project (Phase 4); the chat
  // panel populates this via `setMessagesFromDb` on mount / project switch.
  messages: [],
  // Reason: scenes are populated by Generate (POST /api/generate); empty until then.
  scenes: [],
  // Reason: selection starts empty (nothing focused); panels/SP3-follow-up populate it.
  selection: EMPTY_SELECTION,

  setClipCount: (nextClipCount) => set({ clipCount: nextClipCount }),
  setReelLen: (nextReelLen) => set({ reelLen: nextReelLen }),
  // Reason: a project switch invalidates the prior project's slot selection (indices are
  // project-scoped), so reset to the empty default to avoid pointing at a stale slot.
  setActiveProject: (nextProjectId) => set({ activeProjectId: nextProjectId, selection: EMPTY_SELECTION }),
  adoptProject: (realProjectId, projectName) =>
    set((state) => {
      const alreadyPresent = state.projects.some((project) => project.project_id === realProjectId);
      const projects = alreadyPresent
        ? state.projects
        : [...state.projects, { project_id: realProjectId, project_name: projectName }];
      // Reason: switching projects invalidates the prior project's scenes AND its slot
      // selection; clear both so the UI never shows stale slots or points the chat snapshot
      // at a slot from the previous project.
      return { projects, activeProjectId: realProjectId, scenes: [], selection: EMPTY_SELECTION };
    }),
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
  setMessagesFromDb: (dbMessages) =>
    set({
      messages: dbMessages.map((dbMessage) => ({
        message_id: dbMessage.messageId,
        message_role: mapDbRoleToMessageRole(dbMessage.role),
        message_text: dbMessage.body,
      })),
    }),
  setScenes: (nextScenes) => set({ scenes: nextScenes }),
  setSelection: (nextSelection) =>
    set((state) => ({ selection: { ...state.selection, ...nextSelection } })),
  clearSelection: () => set({ selection: EMPTY_SELECTION }),
}));
