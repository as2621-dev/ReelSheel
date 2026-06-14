# Claude Agent SDK — Internal Automation on the Max Plan

**Status:** decision recorded 2026-06-14.
**Scope:** internal automation only. NOT for the shipped ReelSheel product.

---

## Decision

Run our **internal** Claude-powered automation by wrapping the **Claude Code CLI / Agent SDK**
authenticated against the **Max subscription** (OAuth token) — not a metered Anthropic API key.

This is legitimate because invoking the `claude` CLI / Agent SDK *is* Claude Code usage.

### Hard boundary (do not cross)
- The shipped **ReelSheel product** (anything end users trigger) **must use a Console
  `ANTHROPIC_API_KEY`** (pay-per-token). Using Max-plan OAuth tokens inside a product/service
  offered to users **violates Anthropic's Consumer Terms of Service**.
- OAuth-on-Max is permitted **only** for our own dev/content/ops automation that we run ourselves.

---

## Billing reality (changed 2026-06-15)

Agent SDK / `claude -p` usage on a subscription no longer rides flat interactive limits.
It draws from a **separate monthly Agent-SDK credit pool**, then overflows to pay-as-you-go API rates.

| Plan   | Monthly Agent-SDK credit | After exhausted |
|--------|--------------------------|-----------------|
| Pro    | $20                      | API rates       |
| Max 5× | $100                     | API rates       |
| Max 20×| $200                     | API rates       |

Not unlimited. Budget automation against the monthly credit; overflow is billed like the API.

---

## Setup

### 1. Generate a long-lived token (interactive, run once)
```bash
claude setup-token
```
- Opens browser OAuth, prints a **1-year token once** (it is NOT saved anywhere — copy it).
- Use this instead of `/login` subscription credentials: those expire in ~24h and break
  headless/background runs (no silent refresh).

### 2. Store it (gitignored)
```bash
# .env.local  (already gitignored)  — for automation, NOT the app
CLAUDE_CODE_OAUTH_TOKEN=<token>
```

### 3. Auth precedence gotcha — CRITICAL
If `ANTHROPIC_API_KEY` is present in the same environment, **it wins** and silently switches
to metered API billing. The automation's env must **not** define it (or `unset ANTHROPIC_API_KEY`).

---

## Usage

### Headless CLI
```bash
claude -p "your task" \
  --allowedTools "Read,Edit,Bash" \
  --output-format json          # also: stream-json for token streaming
```
Other useful flags: `--permission-mode acceptEdits`, `--max-turns N`,
`--json-schema '{...}'` (constrain output), `--continue` / `--resume <id>`.
Piped stdin cap: **10 MB**. Parse the `--output-format json` result with `jq` (`.result`, `.usage`).

`--bare` skips hooks/skills/MCP/CLAUDE.md (~100ms vs ~500ms–2s startup, deterministic — good for CI),
**but `--bare` does NOT read `CLAUDE_CODE_OAUTH_TOKEN`** — it needs `ANTHROPIC_API_KEY` or an
`apiKeyHelper`. So bare mode ≠ Max-plan billing. Don't use `--bare` if you want subscription billing.

### Agent SDK
- TS: `npm install @anthropic-ai/claude-agent-sdk`
- Python: `pip install claude-agent-sdk` (Python 3.10+)

The SDK **auto-inherits** auth in this order: `CLAUDE_CODE_OAUTH_TOKEN` →
`ANTHROPIC_API_KEY` (wins if set) → subscription OAuth from `/login`. No token passed in code.

```typescript
import { query } from "@anthropic-ai/claude-agent-sdk";

for await (const message of query({
  prompt: "your task",
  options: { allowedTools: ["Read", "Edit", "Bash"] },
})) {
  console.log(message);
}
```

```python
import asyncio
from claude_agent_sdk import query, ClaudeAgentOptions

async def main():
    async for message in query(
        prompt="your task",
        options=ClaudeAgentOptions(allowed_tools=["Read", "Edit", "Bash"]),
    ):
        print(message)

asyncio.run(main())
```

---

## Caveats checklist
- [ ] ToS: internal automation only — never behind a user-facing ReelSheel feature.
- [ ] `ANTHROPIC_API_KEY` absent from the automation env (else metered billing silently).
- [ ] Use `claude setup-token` (1-year), not `/login` creds (~24h expiry) for headless runs.
- [ ] Don't use `--bare` if you want Max-plan billing (it ignores the OAuth token).
- [ ] Watch the monthly Agent-SDK credit cap; overflow bills at API rates.

## Sources
- Claude Code auth / setup-token: https://code.claude.com/docs/en/authentication
- Headless usage: https://code.claude.com/docs/en/headless.md
- Agent SDK overview: https://code.claude.com/docs/en/agent-sdk/overview.md
- Subscription billing / credits: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
