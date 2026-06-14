# Reference — Conventions

**Why this exists:** distills the global + project CLAUDE.md rules into the specifics this stack uses, so
phase agents code consistently without re-reading both rule files. Where this conflicts with CLAUDE.md,
CLAUDE.md wins — flag the conflict (Rule 7).

**When to update:** when a convention is added or a CLAUDE.md rule is reinterpreted for this stack.

## Naming (verbose, intention-revealing — non-negotiable)
- TS: `PascalCase` components/types, `camelCase` functions/vars, `UPPER_SNAKE_CASE` consts.
- Use full names: `project_id`/`projectId`, `frame_index`, `reference_kind` — never `id`, `idx`, `ref`.
- DB columns snake_case; TS camelCase; map at the data-access boundary.
- Files: components `PascalCase.tsx`; hooks `useThing.ts`; Trigger tasks `kebab-name.ts` matching the task id.

## File structure
```
app/                      # Next.js App Router (routes, layouts, route handlers)
  studio/                 # the Studio screen
  api/                    # route handlers (enqueue tasks, fal webhooks)
components/               # PascalCase UI components (the ported Studio pieces)
lib/                      # supabase clients, gemini + fal clients, anthropic client, logger, pipeline-math
types/                    # shared types mirroring reference/api-contracts.md
trigger/                  # Trigger.dev v4 tasks, one responsibility per file (<500 lines)
supabase/                 # migrations, RLS policies
remotion/                 # the stitch composition
```
- File size: hard cap 1000 LOC; Trigger task / agent-ish files stay <500 LOC. Split by responsibility.

## TypeScript
- `strict: true`. No `any` without an inline justification comment. Explicit types on all data-flow boundaries
  (route handler I/O, task payloads, component props). Validate external input (fal webhooks, form data) with
  **Zod** before trusting it.

## Logging (structured JSON, AI-friendly)
- Use a shared `lib/logger.ts`. Event names snake_case: `frame_generation_started`,
  `clip_generation_failed`. Include contextual fields (`project_id`, `frame_index`, `fal_request_id`).
- Every error log includes `fix_suggestion`. Never log secrets or env-var values.

## Error handling
- API routes return the `ErrorResponse` shape from `api-contracts.md`. Don't swallow errors — surface them
  (Rule 12). On generation failure, set the row `status='failed'` + `error_message` so the UI can offer redo.

## Model vs. code (Rule 5)
- LLM only for judgment: brainstorm, script, scene/prompt/caption writing. Everything deterministic — slot
  indexing, durations, clip↔frame (1:1) mapping, ripple-trim math — is plain TS in `lib/` and unit-tested.

## Comments
- Self-documenting code first. Add `// Reason:` comments only for non-obvious *why* (e.g. the slot-index
  `kf_0i→clip_0i` mapping, fal/Gemini queue TTL choices). No vacuous comments (slop scan will flag them).

## UI fidelity
- Match `reference/design-language.md` tokens exactly. Don't invent colors/spacing. The prototype in
  `documents/design-handoff/` is the visual spec — port it, don't reinterpret it.

## Tests (only when requested per CLAUDE.md, but pipeline math is worth it)
- Tests mirror source: `lib/pipeline-math.test.ts`. Encode *why* (Rule 9): a test must fail if the 1:1:1
  scene→frame→clip mapping or the slot indexing (`clip[i].source_frame_index === i`) breaks. Mock
  Gemini/fal/Anthropic/Supabase at the client boundary — never hit real services.
