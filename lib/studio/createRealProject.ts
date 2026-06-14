import type { Project } from "@/lib/data/projects";
import { logger } from "@/lib/logger";
import { useStudioState } from "@/lib/studio/useStudioState";

/**
 * createRealProject — create a REAL Supabase project via `POST /api/projects` and adopt it
 * into the studio store so chat + Generate are immediately enabled against a uuid project.
 *
 * Reason (Bug 3): the projects rail used to seed mock (non-uuid) ids, so chat was disabled and
 * the only path to a real project was clicking Generate first — inverting the DoD order
 * (create → brainstorm → generate). This shared helper is the single bootstrap used by both the
 * rail's "New project" button and the Composer's pre-Generate `ensureRealProjectId`, so the two
 * never drift (CLAUDE.md Rule 2 — no duplication).
 *
 * On success the new project's DB-issued uuid is adopted as the active project (which clears the
 * prior project's scenes) and returned. On failure it logs with a `fix_suggestion` and returns
 * `null` so callers can fall back gracefully without crashing `/studio` (Rule 12 — fail loud,
 * but don't take down the page).
 *
 * @param projectName Optional display name for the new project (defaults to the API's default).
 * @returns The real project uuid, or `null` if creation failed.
 *
 * @example
 *   const projectId = await createRealProject("Untitled project");
 *   if (projectId) {
 *     // chat + generate are now enabled against the real uuid project
 *   }
 */
export async function createRealProject(projectName?: string): Promise<string | null> {
  try {
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(projectName ? { projectName } : {}),
    });
    if (!response.ok) {
      logger.error("create_real_project_failed", {
        status: response.status,
        fix_suggestion: "Confirm the session; a project is required before chatting or generating.",
      });
      return null;
    }
    const payload = (await response.json()) as { project: Project };
    // Reason: adopt via the store action SP3 added so the rail, chat panel, and composer all see
    // the real uuid as the active project in one shot.
    useStudioState.getState().adoptProject(payload.project.projectId, payload.project.projectName);
    return payload.project.projectId;
  } catch (createError) {
    logger.error("create_real_project_threw", {
      error_message: createError instanceof Error ? createError.message : "unknown error",
      fix_suggestion: "Check the /api/projects POST handler and network connectivity.",
    });
    return null;
  }
}
