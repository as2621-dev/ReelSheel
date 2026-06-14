/**
 * Pipeline action tools — the bounded "do" layer for the screen-aware chat (Phase 5 SP4).
 *
 * After SP1–SP3 let the chat *see* the screen (the live snapshot grounds every reply), this
 * module lets the agent *act* on what it sees via a **small, bounded** tool set:
 *   - `updateScene(sceneIndex, { title?, description? })`
 *   - `updateFramePrompt(frameIndex, imagePrompt)`
 *   - `setReelConfig({ reelSec?, clipCount? })`
 *   - `selectSlot(index)`  (no DB write — returns a selection instruction the client applies)
 *
 * **Trust boundary (Phase 5 SP3, preserved here).** The model only ever *proposes* a tool
 * call; the server is the sole authority. Every tool input is **re-validated server-side with
 * Zod against the CHECK bounds** (`clipCount` 2–6, `reelSec` 10–60, indices in `1..clipCount`)
 * regardless of what the model sent — out-of-bounds is **rejected and surfaced as an error**,
 * never silently clamped or applied (Rule 12). Every write executes through the **Phase 2
 * data-access layer** using the **cookie-bound, RLS-scoped** server client already created in
 * the chat route, so a tool can only ever touch the caller's own project. There is **no second
 * write path** — the handlers map a 1-based slot index to the actual row (via the existing
 * `listScenesByProject` / `listFramesByProject`) and then call the existing
 * `updateScene` / `updateFrame` / `updateProject`.
 *
 * **`setReelConfig` scope limit (Rule 12).** It updates only the project row's config columns
 * (`reel_length_seconds`, `clip_count`). It does **NOT** re-scaffold the frames/clips skeleton:
 * lowering/raising `clipCount` here leaves the existing scene/frame/clip rows untouched, so the
 * 1:1:1 skeleton can become inconsistent with the new `clip_count` until the Phase 4
 * generate/scaffold path re-runs. Re-scaffolding is intentionally out of scope for this
 * sub-phase (no new generation in Phase 5 — see the phase "Out of scope").
 */

import {
  createSdkMcpServer,
  type McpSdkServerConfigWithInstance,
  type Options,
  query,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { listFramesByProject, updateFrame } from "@/lib/data/frames";
import { updateProject } from "@/lib/data/projects";
import { listScenesByProject, updateScene } from "@/lib/data/scenes";
import { logger } from "@/lib/logger";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BrainstormMessage } from "./claude";
import { BRAINSTORM_SYSTEM_PROMPT, STUDIO_CONTEXT_PREAMBLE } from "./prompts";
import { renderStudioContext } from "./studio-context";
import type { StudioSnapshot } from "@/lib/studio/snapshot";

/** CHECK-bound: minimum number of clip slots (reference/api-contracts.md, `clip_count` 2..6). */
export const MIN_CLIP_COUNT = 2;
/** CHECK-bound: maximum number of clip slots. */
export const MAX_CLIP_COUNT = 6;
/** CHECK-bound: minimum reel length in seconds (`reel_length_seconds` 10..60). */
export const MIN_REEL_SEC = 10;
/** CHECK-bound: maximum reel length in seconds. */
export const MAX_REEL_SEC = 60;

/** Free-text cap for a scene title (kept generous; the DB column is unbounded text). */
const SCENE_TITLE_MAX = 200;
/** Free-text cap for a scene description / image prompt. */
const LONG_TEXT_MAX = 4000;

/**
 * Per-request execution context shared by every tool handler.
 *
 * `clipCount` is the **server-trusted** slot count (the project's current `clip_count`, read
 * by the route from the owned project row) — NOT the snapshot's advisory `clipCount`. It is
 * the bound that `selectSlot` and the index-bearing tools validate against, so the trust
 * boundary holds even if the client lies in the snapshot.
 */
export interface PipelineToolContext {
  /** The active project's id (the request `projectId`, already ownership-checked by the route). */
  projectId: string;
  /** Server-trusted slot count (`clip_count` from the owned project row) — the index bound. */
  clipCount: number;
  /** The cookie-bound, RLS-scoped Supabase server client created once in the chat route. */
  supabaseClient: SupabaseClient;
}

/** Discriminator for which tool produced a result (machine-readable, snake_case). */
export type PipelineToolName = "update_scene" | "update_frame_prompt" | "set_reel_config" | "select_slot";

/**
 * The outcome of one tool invocation, returned to the client so the right panel can react
 * (writes already surface via Realtime; `select_slot` is applied client-side from `selection`).
 * Additive to SP3's response — never replaces the assistant text.
 */
export interface PipelineToolResult {
  /** Which tool ran. */
  toolName: PipelineToolName;
  /** Whether the action succeeded. `false` carries an `errorMessage` (e.g. out-of-bounds). */
  ok: boolean;
  /** Human-readable summary of what changed (or why it was rejected). */
  message: string;
  /**
   * For `select_slot` only: the 1-based slot index the client should select. Present only on a
   * successful selection (no DB write happened). Absent for the write tools.
   */
  selection?: { slotIndex: number };
}

/**
 * A 1-based slot index bound to the project's `clipCount`. Built per-request because the upper
 * bound is the project's slot count. Rejects 0, negatives, non-integers, and out-of-range.
 */
function buildSlotIndexSchema(clipCount: number) {
  return z
    .number()
    .int("slot index must be a whole number")
    .min(1, "slot index must be >= 1")
    .max(clipCount, `slot index must be <= clipCount (${clipCount})`);
}

/** Zod schema for `updateScene` tool input (at least one editable field required). */
function buildUpdateSceneInputSchema(clipCount: number) {
  return z
    .object({
      sceneIndex: buildSlotIndexSchema(clipCount),
      title: z.string().trim().min(1).max(SCENE_TITLE_MAX).optional(),
      description: z.string().trim().min(1).max(LONG_TEXT_MAX).optional(),
    })
    .strict()
    .refine((value) => value.title !== undefined || value.description !== undefined, {
      message: "updateScene requires at least one of `title` or `description`",
    });
}

/** Zod schema for `updateFramePrompt` tool input. */
function buildUpdateFramePromptInputSchema(clipCount: number) {
  return z
    .object({
      frameIndex: buildSlotIndexSchema(clipCount),
      imagePrompt: z.string().trim().min(1).max(LONG_TEXT_MAX),
    })
    .strict();
}

/**
 * Zod schema for `setReelConfig` tool input — both fields optional, bounds-enforced, at least
 * one required. `clipCount` 2..6 and `reelSec` 10..60 are the hard CHECK bounds; an
 * out-of-bounds value fails `.parse` and is surfaced as an error (never clamped).
 */
const setReelConfigInputSchema = z
  .object({
    reelSec: z.number().int().min(MIN_REEL_SEC).max(MAX_REEL_SEC).optional(),
    clipCount: z.number().int().min(MIN_CLIP_COUNT).max(MAX_CLIP_COUNT).optional(),
  })
  .strict()
  .refine((value) => value.reelSec !== undefined || value.clipCount !== undefined, {
    message: "setReelConfig requires at least one of `reelSec` or `clipCount`",
  });

/** Zod schema for `selectSlot` tool input. */
function buildSelectSlotInputSchema(clipCount: number) {
  return z.object({ index: buildSlotIndexSchema(clipCount) }).strict();
}

/**
 * Resolve a Zod parse outcome into a uniform `{ ok, message }`-shaped failure when invalid, so
 * every tool surfaces an out-of-bounds/invalid input the same way: as a failed `PipelineToolResult`
 * (NOT a throw, NOT a silent clamp — Rule 12). The model reads `message` and can correct itself.
 */
function rejectionResult(toolName: PipelineToolName, zodMessage: string): PipelineToolResult {
  return {
    toolName,
    ok: false,
    message: `Rejected: ${zodMessage}`,
  };
}

/**
 * Execute `updateScene`: validate the (model-proposed) input against the slot bound, map the
 * 1-based `sceneIndex` to the scene row for this project, and patch it via the data layer.
 *
 * @param rawInput The model-proposed args (unvalidated).
 * @param context The per-request, RLS-scoped execution context.
 * @returns A `PipelineToolResult` — `ok: false` on out-of-bounds/invalid input or a missing slot.
 */
export async function executeUpdateScene(
  rawInput: unknown,
  context: PipelineToolContext,
): Promise<PipelineToolResult> {
  const parsed = buildUpdateSceneInputSchema(context.clipCount).safeParse(rawInput);
  if (!parsed.success) {
    logger.warn("tool_update_scene_rejected", {
      projectId: context.projectId,
      error_message: parsed.error.message,
      fix_suggestion: "sceneIndex must be 1..clipCount and at least one of title/description set.",
    });
    return rejectionResult("update_scene", parsed.error.issues[0]?.message ?? parsed.error.message);
  }

  const { sceneIndex, title, description } = parsed.data;

  // Reason: map slot index → row id via the existing RLS-scoped list (no second write path).
  const scenes = await listScenesByProject(context.projectId, context.supabaseClient);
  const targetScene = scenes.find((scene) => scene.sceneIndex === sceneIndex);
  if (!targetScene) {
    logger.warn("tool_update_scene_slot_missing", {
      projectId: context.projectId,
      sceneIndex,
      fix_suggestion: "Generate the pipeline first so the scene slot exists, then edit it.",
    });
    return {
      toolName: "update_scene",
      ok: false,
      message: `No scene exists at slot ${sceneIndex} yet. Generate the pipeline first.`,
    };
  }

  await updateScene(
    targetScene.sceneId,
    { sceneTitle: title, sceneDescription: description },
    context.supabaseClient,
  );

  logger.info("tool_update_scene_applied", {
    projectId: context.projectId,
    sceneIndex,
    updatedTitle: title !== undefined,
    updatedDescription: description !== undefined,
  });
  return {
    toolName: "update_scene",
    ok: true,
    message: `Updated scene ${sceneIndex}.`,
  };
}

/**
 * Execute `updateFramePrompt`: validate, map the 1-based `frameIndex` to the frame row, and
 * patch its `image_prompt` via the data layer.
 */
export async function executeUpdateFramePrompt(
  rawInput: unknown,
  context: PipelineToolContext,
): Promise<PipelineToolResult> {
  const parsed = buildUpdateFramePromptInputSchema(context.clipCount).safeParse(rawInput);
  if (!parsed.success) {
    logger.warn("tool_update_frame_prompt_rejected", {
      projectId: context.projectId,
      error_message: parsed.error.message,
      fix_suggestion: "frameIndex must be 1..clipCount and imagePrompt must be non-empty.",
    });
    return rejectionResult("update_frame_prompt", parsed.error.issues[0]?.message ?? parsed.error.message);
  }

  const { frameIndex, imagePrompt } = parsed.data;

  const frames = await listFramesByProject(context.projectId, context.supabaseClient);
  const targetFrame = frames.find((frame) => frame.frameIndex === frameIndex);
  if (!targetFrame) {
    logger.warn("tool_update_frame_prompt_slot_missing", {
      projectId: context.projectId,
      frameIndex,
      fix_suggestion: "Generate the pipeline first so the frame slot exists, then edit its prompt.",
    });
    return {
      toolName: "update_frame_prompt",
      ok: false,
      message: `No frame exists at slot ${frameIndex} yet. Generate the pipeline first.`,
    };
  }

  await updateFrame(targetFrame.frameId, { imagePrompt }, context.supabaseClient);

  logger.info("tool_update_frame_prompt_applied", { projectId: context.projectId, frameIndex });
  return {
    toolName: "update_frame_prompt",
    ok: true,
    message: `Updated the image prompt for frame ${frameIndex}.`,
  };
}

/**
 * Execute `setReelConfig`: validate `reelSec`/`clipCount` against the CHECK bounds, then patch
 * the project row's config columns via the data layer.
 *
 * **Does NOT re-scaffold frames/clips** (see module-level note + Rule 12): changing `clipCount`
 * here only writes `clip_count`; the existing 1:1:1 skeleton is left as-is until the Phase 4
 * generate/scaffold path re-runs. The success message states this so the caller is not misled.
 */
export async function executeSetReelConfig(
  rawInput: unknown,
  context: PipelineToolContext,
): Promise<PipelineToolResult> {
  const parsed = setReelConfigInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    logger.warn("tool_set_reel_config_rejected", {
      projectId: context.projectId,
      error_message: parsed.error.message,
      fix_suggestion: `reelSec must be ${MIN_REEL_SEC}..${MAX_REEL_SEC}; clipCount must be ${MIN_CLIP_COUNT}..${MAX_CLIP_COUNT}.`,
    });
    return rejectionResult("set_reel_config", parsed.error.issues[0]?.message ?? parsed.error.message);
  }

  const { reelSec, clipCount } = parsed.data;

  // Reason: reuse the existing project updater — `lib/data/projects.ts` already exposes
  // `updateProject` with `reelLengthSeconds`/`clipCount`, so no inline DB path is needed.
  await updateProject(
    context.projectId,
    { reelLengthSeconds: reelSec, clipCount },
    context.supabaseClient,
  );

  const changedClipCount = clipCount !== undefined;
  logger.info("tool_set_reel_config_applied", {
    projectId: context.projectId,
    reelSec,
    clipCount,
    skeleton_rescaffold: false,
  });
  return {
    toolName: "set_reel_config",
    ok: true,
    // Reason (Rule 12): surface the skeleton limitation when clip_count changes, so the model
    // does not imply slots were added/removed — they were not (no re-scaffold in this phase).
    message: changedClipCount
      ? `Updated reel config (clipCount=${clipCount}${reelSec !== undefined ? `, reelSec=${reelSec}` : ""}). Note: the existing scene/frame/clip slots were not re-scaffolded — re-run Generate to rebuild the pipeline to the new clip count.`
      : `Updated reel length to ${reelSec}s.`,
  };
}

/**
 * Execute `selectSlot`: validate the index against the slot bound and return a **selection
 * instruction** the client applies. This performs **NO DB write** — selection is view state
 * the client owns; the tool only tells it which slot to focus.
 */
export async function executeSelectSlot(
  rawInput: unknown,
  context: PipelineToolContext,
): Promise<PipelineToolResult> {
  const parsed = buildSelectSlotInputSchema(context.clipCount).safeParse(rawInput);
  if (!parsed.success) {
    logger.warn("tool_select_slot_rejected", {
      projectId: context.projectId,
      error_message: parsed.error.message,
      fix_suggestion: "index must be 1..clipCount.",
    });
    return rejectionResult("select_slot", parsed.error.issues[0]?.message ?? parsed.error.message);
  }

  const { index } = parsed.data;
  logger.info("tool_select_slot_instruction", { projectId: context.projectId, slotIndex: index });
  return {
    toolName: "select_slot",
    ok: true,
    message: `Select slot ${index}.`,
    selection: { slotIndex: index },
  };
}

/**
 * Wrap a `PipelineToolResult` as an MCP `CallToolResult` (the shape the SDK `tool()` handler
 * must return). The model reads the text; the route reads the structured result via the
 * `recordResult` side-channel (closure), since MCP tool text is the only model-visible field.
 */
function toCallToolResult(result: PipelineToolResult): {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: result.message }],
    isError: !result.ok,
  };
}

/**
 * Build the in-process SDK MCP tool server that registers the four pipeline tools for ONE
 * chat request, plus the `getResults()` accessor the route uses to collect what ran.
 *
 * Each tool's handler re-validates + executes via the corresponding `execute*` function above
 * (single source of truth for bounds + the RLS-scoped data-access write), records the
 * structured outcome in a closure-captured array, and returns the MCP text result to the model.
 *
 * The route registers `server` under `options.mcpServers` and, after the agentic turn, reads
 * `getResults()` to return the applied tool outcomes to the client (additive to the reply).
 *
 * @param context The per-request, ownership-checked, RLS-scoped execution context.
 * @returns The SDK MCP server config + a `getResults()` accessor.
 *
 * @example
 *   const { server, getResults } = buildPipelineToolServer({ projectId, clipCount, supabaseClient });
 *   // ...run query() with options.mcpServers = { pipeline: server } ...
 *   const applied = getResults(); // PipelineToolResult[]
 */
export function buildPipelineToolServer(context: PipelineToolContext): {
  server: McpSdkServerConfigWithInstance;
  getResults: () => PipelineToolResult[];
} {
  const results: PipelineToolResult[] = [];
  const record = (result: PipelineToolResult): void => {
    results.push(result);
  };

  const server = createSdkMcpServer({
    name: "pipeline",
    version: "1.0.0",
    tools: [
      tool(
        "updateScene",
        "Edit the title and/or description of the scene at a 1-based slot index (1..clipCount). At least one of title/description is required.",
        {
          sceneIndex: z.number().int().describe("1-based slot index of the scene to edit (1..clipCount)"),
          title: z.string().optional().describe("New scene title"),
          description: z.string().optional().describe("New scene description / visual brief"),
        },
        async (args) => {
          const result = await executeUpdateScene(args, context);
          record(result);
          return toCallToolResult(result);
        },
      ),
      tool(
        "updateFramePrompt",
        "Replace the image prompt of the keyframe at a 1-based slot index (1..clipCount).",
        {
          frameIndex: z.number().int().describe("1-based slot index of the frame to edit (1..clipCount)"),
          imagePrompt: z.string().describe("New keyframe image prompt"),
        },
        async (args) => {
          const result = await executeUpdateFramePrompt(args, context);
          record(result);
          return toCallToolResult(result);
        },
      ),
      tool(
        "setReelConfig",
        `Change the reel length (reelSec, ${MIN_REEL_SEC}..${MAX_REEL_SEC}) and/or the clip count (clipCount, ${MIN_CLIP_COUNT}..${MAX_CLIP_COUNT}). Does NOT re-scaffold existing slots.`,
        {
          reelSec: z.number().int().optional().describe(`Reel length in seconds (${MIN_REEL_SEC}..${MAX_REEL_SEC})`),
          clipCount: z
            .number()
            .int()
            .optional()
            .describe(`Number of clip slots (${MIN_CLIP_COUNT}..${MAX_CLIP_COUNT})`),
        },
        async (args) => {
          const result = await executeSetReelConfig(args, context);
          record(result);
          return toCallToolResult(result);
        },
      ),
      tool(
        "selectSlot",
        "Focus a slot on the screen (1..clipCount). Returns a selection instruction; does not change any data.",
        {
          index: z.number().int().describe("1-based slot index to select (1..clipCount)"),
        },
        async (args) => {
          const result = await executeSelectSlot(args, context);
          record(result);
          return toCallToolResult(result);
        },
      ),
    ],
  });

  return { server, getResults: () => results };
}

/**
 * The fully-qualified MCP tool names the SDK exposes for the pipeline server (server name
 * `pipeline` → `mcp__pipeline__<toolName>`). Passed to `options.allowedTools` so ONLY these
 * four tools are callable — no file/bash/other tools leak into a product chat turn.
 */
export const PIPELINE_TOOL_NAMES = [
  "mcp__pipeline__updateScene",
  "mcp__pipeline__updateFramePrompt",
  "mcp__pipeline__setReelConfig",
  "mcp__pipeline__selectSlot",
] as const;

/**
 * Latest capable Claude model at build time (mirrors `lib/ai/claude.ts`'s `CLAUDE_MODEL`). The
 * tool-enabled path is its own SDK call (it registers `mcpServers`/`allowedTools`), so it sets
 * the model here rather than reusing `claude.ts`'s private `runTextQuery`.
 */
const CLAUDE_MODEL = "claude-opus-4-8";

/**
 * Turn budget for a tool-enabled turn — enough headroom for the model to read the screen
 * context, call one or more pipeline tools, and produce a final text reply. Bounded (Rule 6 /
 * "no multi-step agent autonomy" — Phase 5 Out of scope) so a turn cannot run an unbounded loop.
 */
const TOOL_QUERY_MAX_TURNS = 6;

/** The shape a tool-enabled reply returns to the chat route. Additive to SP3's plain string. */
export interface ToolEnabledReply {
  /** The assistant's final plain-text reply (same channel as the SP3 reply). */
  assistantText: string;
  /** The structured outcomes of any tools the agent invoked this turn (empty if none). */
  toolResults: PipelineToolResult[];
}

/**
 * Render the chat history into the single prompt body (mirrors `claude.ts`'s private
 * `renderTranscript`; duplicated here because that helper is not exported and `claude.ts` is
 * out of this sub-phase's file scope — Rule 3).
 */
function renderTranscript(messages: BrainstormMessage[]): string {
  return messages
    .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.body}`)
    .join("\n\n");
}

/**
 * Drive a single tool-enabled chat turn: the agent reads the screen context, MAY call the
 * bounded pipeline tools (each re-validated + executed server-side via the RLS-scoped client in
 * `context`), and returns its final text plus the structured tool outcomes.
 *
 * This is the screen-aware *act* path (Phase 5 SP4). It is a sibling of
 * `brainstormReplyWithContext` (SP2) — same model, same context preamble + rendering — but it
 * registers the in-process pipeline MCP server and allows ONLY those four tools (`allowedTools`
 * + `strictMcpConfig`), so no file/bash/other tool can run in a product chat turn.
 *
 * The model only *proposes* tool calls; the handlers in `buildPipelineToolServer` are the sole
 * authority (Zod bounds + RLS-scoped data-access). Out-of-bounds calls come back as failed tool
 * results the model can see and react to — never silent clamps (Rule 12).
 *
 * @param messages The full conversation (oldest-first), including the just-saved user turn.
 * @param snapshot The validated, project-matched live Studio snapshot (advisory context).
 * @param context The per-request, ownership-checked, RLS-scoped execution context.
 * @returns The assistant text + any applied tool results.
 */
export async function brainstormReplyWithTools(
  messages: BrainstormMessage[],
  snapshot: StudioSnapshot,
  context: PipelineToolContext,
): Promise<ToolEnabledReply> {
  const { server, getResults } = buildPipelineToolServer(context);

  const contextBlock = `${STUDIO_CONTEXT_PREAMBLE}\n\n${renderStudioContext(snapshot)}`;
  const prompt = `${contextBlock}\n\n${renderTranscript(messages)}`;

  const options: Options = {
    model: CLAUDE_MODEL,
    systemPrompt: BRAINSTORM_SYSTEM_PROMPT,
    maxTurns: TOOL_QUERY_MAX_TURNS,
    // Reason: register the in-process pipeline tools and allow ONLY them — no file/bash tools,
    // no on-disk MCP/agent config leaks into a product call (`strictMcpConfig`).
    mcpServers: { pipeline: server },
    allowedTools: [...PIPELINE_TOOL_NAMES],
    strictMcpConfig: true,
    settingSources: [],
  };

  logger.info("brainstorm_reply_with_tools_started", {
    projectId: context.projectId,
    clipCount: context.clipCount,
    messageCount: messages.length,
  });

  let assistantText: string | null = null;
  try {
    for await (const message of query({ prompt, options })) {
      if (message.type === "result") {
        if (message.subtype !== "success") {
          throw new Error(`Claude tool query returned error result: ${message.subtype}`);
        }
        assistantText = message.result;
      }
    }
  } catch (error) {
    logger.error("brainstorm_reply_with_tools_failed", {
      projectId: context.projectId,
      error_message: error instanceof Error ? error.message : String(error),
      fix_suggestion:
        "Verify CLAUDE_CODE_OAUTH_TOKEN (dev) / ANTHROPIC_API_KEY (prod) and that the pipeline MCP tools registered.",
    });
    throw error;
  }

  if (assistantText === null) {
    throw new Error("brainstormReplyWithTools: no terminal result from the SDK query");
  }

  const toolResults = getResults();
  logger.info("brainstorm_reply_with_tools_completed", {
    projectId: context.projectId,
    replyLength: assistantText.length,
    toolCallCount: toolResults.length,
  });
  return { assistantText: assistantText.trim(), toolResults };
}
