import { anthropic } from "@ai-sdk/anthropic"
import { type AgentDefinition, defineAgent } from "eve"

/**
 * Root runtime configuration for the Agency Eve app.
 *
 * The actual business logic lives in typed tools under agent/tools/ and in
 * subagents under agent/subagents/. This file only chooses the default model
 * and runtime options.
 */
const agent: AgentDefinition = defineAgent({
  description:
    "Agency, Propaganda's Slack-native concierge. It turns loose client Requests into clear project direction, then routes research, memory, and quote-drafting work to backend-only subagents.",
  model: anthropic("claude-opus-4-8"),
})

export default agent
