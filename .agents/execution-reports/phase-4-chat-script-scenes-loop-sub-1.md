# Execution Report — Phase 4, Sub-phase 1

**Sub-phase:** Claude Agent SDK judgment service + prompts
**Status:** SUCCESS
**Date:** 2026-06-14

## What shipped
Typed judgment functions on the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`, `query()`),
with prompt constants encoding product rules, Zod schemas validating outputs into
`api-contracts.md` types, and a fully-mocked Vitest suite.

## Files touched
- `lib/ai/claude.ts` — the three judgment functions
- `lib/ai/prompts.ts` — prompt string constants + builders
- `lib/ai/schemas.ts` — Zod schemas (incl. exact-count enforcement)
- `lib/ai/ai.test.ts` — Vitest tests, SDK mocked
- `package.json` + `package-lock.json` — added `zod@^4.4.3`, `@anthropic-ai/claude-agent-sdk@^0.3.177`

## Validation
- `npm test` — PASS (20 tests across 2 files; the 8 SP1 tests + 12 pre-existing pipeline-math)
- `npx tsc --noEmit` — PASS (exit 0)
- `npm run lint` (biome) — PASS (47 files, no fixes)
- `npm run build` (next build) — PASS (compiled successfully, exit 0)

## Definition of done
PASS. `npm test` with the Agent SDK mocked returns a validated `Scene[]` of length `clipCount`
(happy path, clipCount=4 → 4 scenes indexed 1..4), AND rejects malformed output (non-JSON →
throws; missing field → Zod throws) and wrong scene counts (Zod throws). No real SDK/API call.

## Notes / decisions for SP2/SP3
- **Auth:** no key read or hardcoded; SDK auto-inherits env auth. `allowedTools: []` and
  `settingSources: []` keep these product calls tool-free and isolated from local settings.
- **Model id:** `claude-opus-4-8` (constant `CLAUDE_MODEL` in `claude.ts` — single change point;
  master-plan open question #6).
- **`query()` call shape (real SDK v0.3.177):** `query({ prompt: string, options })` returns an
  `AsyncGenerator<SDKMessage>`. We drain to the terminal `type:"result"` message and read
  `message.result` (string) when `subtype === "success"`; any other subtype throws.

### Exported signatures (for SP2/SP3 imports)
From `lib/ai/claude.ts`:
- `interface BrainstormMessage { role: "user" | "assistant"; body: string }`
- `brainstormReply(messages: BrainstormMessage[]): Promise<string>`
- `writeScript(idea: string, reelLengthSeconds: number, clipCount: number): Promise<string>`
- `breakdownScenes(script: string, clipCount: number, reelLengthSeconds?: number): Promise<GeneratedScene[]>`
  - default `reelLengthSeconds = 60`

From `lib/ai/schemas.ts`:
- `interface GeneratedScene { sceneIndex: number; sceneTitle: string; sceneDescription: string; sceneSpanLabel: string }`
- `ModelSceneSchema`, `ModelSceneBreakdownSchema`, `buildSceneBreakdownSchema(clipCount)`
- types `ModelScene`, `ModelSceneBreakdown`

`GeneratedScene` maps 1:1 onto `lib/data/scenes.ts` `CreateSceneInput` minus `projectId`
(SP3 adds `projectId` per scene before calling `createScenes`).

## Concerns
- **Path alias:** Vitest has no `@/` alias config in this repo, so `lib/ai/claude.ts` uses
  **relative** imports (`../logger`, `./prompts`, `./schemas`) to match the existing
  `lib/pipeline-math.ts` test-able convention. SP2/SP3 route handlers (under Next, which does
  resolve `@/`) can import these via `@/lib/ai/claude` normally.
- `breakdownScenes` takes an optional `reelLengthSeconds` only to compute the deterministic
  `sceneSpanLabel`; SP3 should pass the project's real reel length for accurate labels.
