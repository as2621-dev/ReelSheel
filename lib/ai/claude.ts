/**
 * Claude Agent SDK judgment layer (reference/integrations.md, reference/api-contracts.md).
 *
 * Three typed, near-pure judgment functions built on `@anthropic-ai/claude-agent-sdk`'s
 * `query()`:
 *   - `brainstormReply(messages)`   → assistant reply text
 *   - `writeScript(idea, reelSec, clipCount)` → script text
 *   - `breakdownScenes(script, clipCount)`    → exactly `clipCount` validated scenes
 *
 * **No API key in source.** The SDK auto-inherits auth from the environment
 * (`CLAUDE_CODE_OAUTH_TOKEN` in dev → `ANTHROPIC_API_KEY` in prod); we never read or pass
 * a key here (reference/claude-agent-sdk-automation.md — ToS hard boundary). Only the
 * judgment lives here; the deterministic slot index + span label are computed in code
 * (CLAUDE.md Rule 5), and the scene breakdown is JSON-constrained + Zod-validated.
 */

import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { StudioSnapshot } from "@/lib/studio/snapshot";
import { logger } from "../logger";
import {
  BRAINSTORM_SYSTEM_PROMPT,
  BREAKDOWN_SCENES_SYSTEM_PROMPT,
  STUDIO_CONTEXT_PREAMBLE,
  WRITE_SCRIPT_SYSTEM_PROMPT,
  buildBreakdownScenesUserPrompt,
  buildWriteScriptUserPrompt,
} from "./prompts";
import { buildSceneBreakdownSchema, type GeneratedScene } from "./schemas";
import { renderStudioContext } from "./studio-context";

/**
 * Latest capable Claude model at build time (master-plan open question #6; the
 * `/claude-api` skill is the live reference). One-line change point when a newer model
 * ships.
 */
const CLAUDE_MODEL = "claude-opus-4-8";

/** A single chat turn passed to `brainstormReply`. */
export interface BrainstormMessage {
  role: "user" | "assistant";
  /** Plain-text body (the chat stores `body` as plain text — api-contracts.md). */
  body: string;
}

/**
 * Run a single `query()` to completion and return its final assistant text.
 *
 * The SDK yields a stream of `SDKMessage`s and emits a terminal `type: "result"` message
 * carrying the full text in `result`. We drain to that message rather than concatenating
 * deltas. A `subtype: "error_*"` result, or no result at all, throws loudly (Rule 12).
 *
 * Each call has no tools — these are pure text-judgment steps, not agentic tool loops. We
 * allow a small `maxTurns` headroom (Bug 2): with `maxTurns: 1` the model intermittently
 * consumed the single turn on an internal/preamble assistant turn (or under rate-limit
 * backoff) before emitting a `success` result, hard-failing with `error_max_turns`. A small
 * budget lets the single judgment reliably reach its terminal success.
 *
 * @param prompt The fully-rendered user prompt.
 * @param systemPrompt The system prompt that sets the role/rules for this step.
 * @param eventName Structured-log event name for tracing this judgment call.
 * @returns The model's final text output.
 */

/**
 * Max turns per judgment call — small headroom so a single text step reliably reaches its
 * terminal `success` result even when the model emits a preamble turn first (Bug 2).
 */
const QUERY_MAX_TURNS = 4;

/** How many extra attempts to make on a transient non-success result before giving up (Bug 2). */
const QUERY_MAX_RETRIES = 2;

/** Result subtypes that are transient (worth a bounded retry) rather than a hard input error. */
const TRANSIENT_RESULT_SUBTYPES = new Set(["error_max_turns"]);

/**
 * Drain one `query()` to its terminal result. Returns the success text, or a typed marker so
 * the caller can decide whether to retry (transient) or throw (hard failure).
 */
async function drainTextQueryOnce(
  prompt: string,
  options: Options,
): Promise<{ ok: true; text: string } | { ok: false; subtype: string }> {
  let resultText: string | null = null;
  let failureSubtype: string | null = null;

  for await (const message of query({ prompt, options })) {
    if (message.type === "result") {
      if (message.subtype !== "success") {
        failureSubtype = message.subtype;
        continue;
      }
      resultText = message.result;
    }
  }

  if (resultText !== null) {
    return { ok: true, text: resultText };
  }
  return { ok: false, subtype: failureSubtype ?? "no_result" };
}

async function runTextQuery(prompt: string, systemPrompt: string, eventName: string): Promise<string> {
  const options: Options = {
    model: CLAUDE_MODEL,
    systemPrompt,
    maxTurns: QUERY_MAX_TURNS,
    // Reason: text judgment only — no file/bash tools, and no project settings files
    // should leak into these product calls.
    allowedTools: [],
    settingSources: [],
  };

  let lastFailureSubtype = "no_result";

  try {
    // Reason (Bug 2): bounded retry on a transient non-success result (e.g. `error_max_turns`
    // under rate-limit backoff). Hard input errors (any non-transient subtype) throw immediately.
    for (let attempt = 0; attempt <= QUERY_MAX_RETRIES; attempt += 1) {
      const outcome = await drainTextQueryOnce(prompt, options);
      if (outcome.ok) {
        return outcome.text.trim();
      }

      lastFailureSubtype = outcome.subtype;
      if (!TRANSIENT_RESULT_SUBTYPES.has(outcome.subtype)) {
        throw new Error(`Claude query returned error result: ${outcome.subtype}`);
      }

      logger.warn(`${eventName}_retrying`, {
        model: CLAUDE_MODEL,
        attempt: attempt + 1,
        max_attempts: QUERY_MAX_RETRIES + 1,
        result_subtype: outcome.subtype,
        fix_suggestion: "Transient result (e.g. error_max_turns / rate limit); retrying the judgment call.",
      });
    }

    // Exhausted retries on a transient subtype — fail loud (Rule 12).
    throw new Error(`Claude query returned error result: ${lastFailureSubtype}`);
  } catch (error) {
    logger.error(`${eventName}_failed`, {
      model: CLAUDE_MODEL,
      error_message: error instanceof Error ? error.message : String(error),
      fix_suggestion:
        "Verify CLAUDE_CODE_OAUTH_TOKEN (dev) or ANTHROPIC_API_KEY (prod) is set and the SDK can reach the model.",
    });
    throw error;
  }
}

/**
 * Generate the next assistant brainstorm reply from the conversation so far.
 *
 * @param messages The chat history in order (user/assistant turns).
 * @returns The assistant's plain-text reply.
 *
 * @example
 *   const reply = await brainstormReply([
 *     { role: "user", body: "I want a reel about cold brew at home." },
 *   ]);
 */
export async function brainstormReply(messages: BrainstormMessage[]): Promise<string> {
  logger.info("brainstorm_reply_started", { messageCount: messages.length });
  const reply = await runTextQuery(renderTranscript(messages), BRAINSTORM_SYSTEM_PROMPT, "brainstorm_reply");
  logger.info("brainstorm_reply_completed", { replyLength: reply.length });
  return reply;
}

/**
 * Render the chat history into the single prompt body shared by both brainstorm paths. The
 * latest user turn is the ask and prior turns are context. (M1 returns the whole reply —
 * streaming is a later add.)
 *
 * @param messages The chat history in order.
 * @returns The transcript text (`User: ...\n\nAssistant: ...`).
 */
function renderTranscript(messages: BrainstormMessage[]): string {
  return messages
    .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.body}`)
    .join("\n\n");
}

/**
 * Generate the next assistant brainstorm reply, grounded in a snapshot of what the user is
 * currently looking at on the Studio screen (Phase 5).
 *
 * Identical to {@link brainstormReply} except the rendered Studio context (under
 * {@link STUDIO_CONTEXT_PREAMBLE}) is injected ahead of the conversation, so Claude answers
 * about *this* reel in *this* state. Reuses the exact same SDK call path, auth precedence, and
 * model id — only the prompt body differs (the snapshot block is prepended).
 *
 * The snapshot is **advisory context only** (the user's current view); it is never an
 * authorization source — the API route enforces ownership/RLS (Phase 5 SP3).
 *
 * @param messages The chat history in order (user/assistant turns).
 * @param snapshot The serialized current Studio screen (from `buildStudioSnapshot`).
 * @returns The assistant's plain-text reply.
 *
 * @example
 *   const reply = await brainstormReplyWithContext(
 *     [{ role: "user", body: "make the scene I'm looking at punchier" }],
 *     snapshot,
 *   );
 */
export async function brainstormReplyWithContext(
  messages: BrainstormMessage[],
  snapshot: StudioSnapshot,
): Promise<string> {
  logger.info("brainstorm_reply_with_context_started", {
    messageCount: messages.length,
    projectId: snapshot.activeProjectId,
    slotCount: snapshot.slots.length,
  });

  // Reason: the screen context is prepended (under its framing preamble) ahead of the
  // transcript so the model reads the current screen before the ask. Same SDK call otherwise.
  const contextBlock = `${STUDIO_CONTEXT_PREAMBLE}\n\n${renderStudioContext(snapshot)}`;
  const prompt = `${contextBlock}\n\n${renderTranscript(messages)}`;

  const reply = await runTextQuery(prompt, BRAINSTORM_SYSTEM_PROMPT, "brainstorm_reply_with_context");
  logger.info("brainstorm_reply_with_context_completed", { replyLength: reply.length });
  return reply;
}

/**
 * Write a reel script from a brainstormed idea, sized to the reel length and structured
 * as exactly `clipCount` beats (one per clip).
 *
 * @param idea The concept to script.
 * @param reelLengthSeconds Reel length in seconds (10..60).
 * @param clipCount Number of clips/beats (2..6).
 * @returns The script text.
 *
 * @example
 *   const script = await writeScript("cold brew at home", 30, 3);
 */
export async function writeScript(idea: string, reelLengthSeconds: number, clipCount: number): Promise<string> {
  logger.info("write_script_started", { reelLengthSeconds, clipCount });
  const prompt = buildWriteScriptUserPrompt(idea, reelLengthSeconds, clipCount);
  const script = await runTextQuery(prompt, WRITE_SCRIPT_SYSTEM_PROMPT, "write_script");
  logger.info("write_script_completed", { scriptLength: script.length });
  return script;
}

/**
 * Compute the deterministic display span label for a scene slot (CLAUDE.md Rule 5 —
 * this is arithmetic, not judgment). Evenly divides the reel across the clips so each
 * scene shows e.g. "0–15s". Rounds to whole seconds for a clean label.
 *
 * @param sceneIndex 1-based slot index.
 * @param reelLengthSeconds Total reel length.
 * @param clipCount Number of clips.
 * @returns A label like "0–15s".
 */
function spanLabelForScene(sceneIndex: number, reelLengthSeconds: number, clipCount: number): string {
  const perClip = reelLengthSeconds / clipCount;
  const startSeconds = Math.round(perClip * (sceneIndex - 1));
  const endSeconds = Math.round(perClip * sceneIndex);
  return `${startSeconds}–${endSeconds}s`;
}

/**
 * Break a finished script into exactly `clipCount` scenes (one per clip).
 *
 * The model returns JSON `{ scenes: [{ sceneTitle, sceneDescription }] }`; we parse it,
 * validate with a Zod schema that **enforces the exact scene count** (the 1:1:1 invariant
 * — a wrong count throws), then enrich each scene with its deterministic `sceneIndex`
 * (1..N) and `sceneSpanLabel`. Sub-phase 3 persists the result via `lib/data/scenes.ts`.
 *
 * @param script The finished script text.
 * @param clipCount The exact number of scenes to produce (2..6).
 * @param reelLengthSeconds Reel length, used only to compute span labels (default 60).
 * @returns Exactly `clipCount` validated, enriched scenes in playback order.
 * @throws If the JSON is malformed, the shape is wrong, or the scene count !== clipCount.
 *
 * @example
 *   const scenes = await breakdownScenes(script, 4, 60);
 *   scenes.length; // 4
 *   scenes[0].sceneIndex; // 1
 */
export async function breakdownScenes(
  script: string,
  clipCount: number,
  reelLengthSeconds = 60,
): Promise<GeneratedScene[]> {
  logger.info("breakdown_scenes_started", { clipCount, reelLengthSeconds });

  const prompt = buildBreakdownScenesUserPrompt(script, clipCount);
  const rawText = await runTextQuery(prompt, BREAKDOWN_SCENES_SYSTEM_PROMPT, "breakdown_scenes");

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (error) {
    logger.error("breakdown_scenes_failed", {
      clipCount,
      error_message: `model output was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      fix_suggestion: "The model must return JSON only; tighten BREAKDOWN_SCENES_SYSTEM_PROMPT if it adds prose.",
    });
    throw new Error("breakdownScenes: model output was not valid JSON");
  }

  // Zod throws on malformed shape OR wrong scene count — both are hard failures.
  const breakdown = buildSceneBreakdownSchema(clipCount).parse(parsedJson);

  const scenes: GeneratedScene[] = breakdown.scenes.map((scene, arrayIndex) => {
    const sceneIndex = arrayIndex + 1;
    return {
      sceneIndex,
      sceneTitle: scene.sceneTitle,
      sceneDescription: scene.sceneDescription,
      sceneSpanLabel: spanLabelForScene(sceneIndex, reelLengthSeconds, clipCount),
    };
  });

  logger.info("breakdown_scenes_completed", { sceneCount: scenes.length });
  return scenes;
}
