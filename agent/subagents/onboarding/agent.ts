import { anthropic } from "@ai-sdk/anthropic"
import { type AgentDefinition, defineAgent } from "eve"

const onboardingOutputSchema = {
  type: "object",
  properties: {
    reply: { type: "string" },
    completed: { type: "boolean" },
    memoryRecords: {
      type: "array",
      items: {
        type: "object",
        properties: {
          content: { type: "string" },
          source: { type: "string" },
        },
        required: ["content"],
      },
    },
  },
  required: ["reply", "completed"],
} as const

const agent: AgentDefinition = defineAgent({
  description:
    "Conducts a friendly, stateless onboarding conversation in Slack DMs. Returns a reply and any facts to remember about the client.",
  model: anthropic("claude-opus-4-8"),
  outputSchema: onboardingOutputSchema,
})

export default agent
