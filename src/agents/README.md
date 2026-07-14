# Agent directory layout

Agency uses Vercel Eve's filesystem-first conventions. Each Eve agent or tool
lives under `agent/` and is auto-discovered at build time.

## Where each Agency Eve agent will live

- **Root agent runtime config** — `agent/agent.ts`
- **Always-on system prompt** — `agent/instructions.md`
- **Intake Agent** — `agent/subagents/intake/` (client-facing thread → Brief)
- **Quote drafting** — `src/quote/draft-runner.ts` (Brief → internal Quote; plain backend code called from the quote trigger, not an Eve agent/tool, so the Request/Vendor ids stay ordinary function arguments)
- **Research Pass** — orchestrated backend-side by `src/research/runner.ts`
  (`runResearchPass`), which holds the Request id, scores findings, and persists
  Research Notes. When `RESEARCH_SOURCE=agent`, the actual web research runs as a
  bounded agentic loop in the `agent/subagents/research/` sandbox (native
  `web_search` + `web_fetch`); the subagent returns findings only and never sees
  the Request id, so no id crosses the model boundary.
- **Memory Agent** — `agent/subagents/memory/` (Onboarding Scan + memory retrieval)
- **Review Publisher** — `agent/tools/publish-review.ts` (posts internal review message)
- **Client Messenger** — `agent/tools/send-client-message.ts` (posts approved client reply)
- **Shared domain logic / types / DB** — `src/` (consumed by tools and subagents)

This `src/agents/` directory is intentionally left empty for now. It is a
convenient place for shared agent orchestration utilities if future slices need
logic that is too heavy for a single Eve tool file.
