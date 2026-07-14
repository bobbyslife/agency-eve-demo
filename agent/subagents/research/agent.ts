import { anthropic } from "@ai-sdk/anthropic"
import { type AgentDefinition, defineAgent } from "eve"
import { researchOutputSchema } from "../../../src/agents/eve/schemas.js"

/**
 * Research subagent.
 *
 * Runs a bounded, multi-step web-research loop for a single topic inside its
 * sandbox using the built-in `web_search` and `web_fetch` tools, then returns
 * source-cited findings via the structured output schema. It never receives the
 * Request id and never writes to the database — the backend (`runResearchPass`)
 * scores and persists the findings against the trusted requestId, so no id
 * crosses the model boundary (the same discipline that keeps quote drafting off
 * the LLM router hop).
 *
 * `bash` and `ask_question` are disabled via sentinels in `tools/`.
 */
const agent: AgentDefinition = defineAgent({
  description:
    "Run a bounded agentic web-research loop for one topic and return source-cited findings.",
  model: anthropic("claude-opus-4-8"),
  outputSchema: researchOutputSchema,
})

export default agent
