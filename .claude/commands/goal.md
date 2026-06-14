---
description: Run every phase of a milestone end-to-end by driving /run-phase across all phase files in order, gating on missing secrets. Full autopilot; one commit per phase.
argument-hint: [optional: milestone name or phase glob; default = all plans/phase-*.md in order]
---

# Goal — Multi-Phase Runner

You are the **goal orchestrator**. You sit one level above `/run-phase`: you sequence every
phase of a milestone, pause only when a phase needs a secret the user hasn't supplied, and let
each phase's own sub-agents do all the coding. **You never write feature code yourself** (Rule 5).
You produce no extra commits — `/run-phase` makes exactly one atomic commit per phase.

## Step 0 — Load inputs (lightly)

Read:
- `CLAUDE.md` — project rules and the command order
- `plans/master-plan.md` — milestones and big-picture context
- `.env.example` — the canonical list of secret names
- `.claude/commands/run-phase.md` — the per-phase procedure you delegate to

Resolve the **ordered phase list**: all `plans/phase-*.md` sorted by phase number, filtered to the
milestone in `$ARGUMENTS` if one was given (otherwise all phases). Confirm each file exists and has
exactly 4 sub-phases (3 only if it's a documented `/plan-phases` exception). If anything is off, stop
and ask (Rule 1).

**Working tree:** if dirty with pre-existing, unrelated changes (e.g. planning/reference docs not yet
committed), commit that baseline first (a `docs:`/`chore:` commit) or stash it, so each phase diff is
isolated. Then create a feature branch off `main` for the milestone build (never build directly on
`main`). State which branch you're on.

## Step 1 — Build the secret map

For each phase, derive the external secrets its Definition-of-Done requires. Map by reading the phase
file's dependencies/inputs and matching against `.env.example`. Typical M1 map:

| Phase pattern | Secrets required to pass DoD |
|---|---|
| Foundation / UI / design / local-state | none |
| Supabase / backend / auth | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL` + a provisioned project |
| Chat / script / Claude Agent SDK | **dev:** `CLAUDE_CODE_OAUTH_TOKEN` (run `claude setup-token`; keep `ANTHROPIC_API_KEY` unset). **prod:** `ANTHROPIC_API_KEY` (ToS — see `reference/claude-agent-sdk-automation.md`) |
| Keyframes / image / Gemini Batch (M2) | `GEMINI_API_KEY` (Nano Banana Pro, `gemini-3-pro-image-preview`) |
| Clips / video / Seedance / fal (M3) | `FAL_KEY` (Seedance 2.0 i2v) |
| Stitch / export / Remotion (M4) | none (local render); `AWS_*` only if Remotion Lambda is chosen |

Phases needing no secrets run unattended. Phases needing secrets are **gates**.

## Step 2 — Goal progress file

Create or read `plans/[milestone-slug]-goal-progress.md`:

```markdown
# Goal Progress: [milestone-slug]

**Branch:** [feature-branch]
**Phases (in order):**
- [ ] phase-1-...  — PENDING
- [ ] phase-2-...  — PENDING (GATE: Supabase)
- [ ] phase-3-...  — PENDING
- [ ] phase-4-...  — PENDING (GATE: Anthropic)
```

On re-invoke, skip phases already DONE (resumable, Rule 10). Verify with `git log` that a "DONE"
phase actually has its commit before trusting it.

## Step 3 — Phase loop (sequential, autopilot)

For each PENDING phase, in order:

### 3a — Secret gate
If the phase requires secrets, check they are present and non-placeholder in `.env.local`. If any are
missing → **STOP. Do not proceed, do not fabricate keys, do not fake the DoD** (Rule 12). Print:
> "GATE — Phase [name] needs these keys in `.env.local` before I can run it: [exact var names].
> Paste them (and any later-phase keys you have, to skip future gates), then tell me to continue."
Wait for the user. Re-check after they respond.

### 3b — Run the phase
Execute the **entire `/run-phase` procedure** on this phase file (Steps 0→5 of `run-phase.md`):
spawn 4 fresh-context sub-agents (one per sub-phase) → each does implement → self-review → fix →
validate → report (no commit) → then the phase-level DoD + slop scan + CSO-lite passes → then ONE
atomic commit. Honor run-phase's own parallel-vs-sequential decision and its resume/progress file.

### 3c — Process result
- **All sub-phases SUCCESS + phase DoD/slop/CSO PASS + commit made:** mark the phase DONE in the goal
  progress file, record the commit hash, continue to the next phase.
- **Any failure:** STOP. Mark the phase FAILED. Surface the failing sub-phase, its report path under
  `.agents/execution-reports/`, and the reason. Suggest `/rca [failure]`. Do **not** auto-retry, do
  **not** skip ahead to later phases (they depend on this one).

## Step 4 — Final summary

When every phase is DONE, write `plans/[milestone-slug]-goal-report.md`:
- One row per phase: name, commit hash, DoD result, links to its 4 sub-phase reports.
- Total commits, branch name, anything logged to `.agents/cso-findings/`.

Then output a short summary and the next action (Rule 13) — typically `/office-hours`, opening a PR,
or the next milestone's `/plan-phases`.

## Rules
- Rule 5 — you orchestrate; sub-agents write code. You never touch feature files.
- Rule 7 — never blend conflicting patterns; each phase follows its own plan.
- Rule 10 — the goal progress file is your checkpoint; re-read it if you lose track.
- Rule 12 — fail loud. A gate with missing secrets stops the run. A failed phase stops the run.
  Never mark a phase DONE if its DoD didn't actually pass.
- Rule 13 — end every turn naming the single most likely next move.
