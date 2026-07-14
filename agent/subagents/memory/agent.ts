import { anthropic } from "@ai-sdk/anthropic"
import { type AgentDefinition, defineAgent } from "eve"

const memoryOutputSchema = {
  type: "object",
  properties: {
    operation: { type: "string", enum: ["retrieve", "record", "onboard"] },
    snippets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          memoryId: { type: "string" },
          content: { type: "string" },
          source: { type: "string" },
          relevanceScore: { type: "number" },
        },
        required: ["memoryId", "content", "source"],
      },
    },
    memoryId: { type: "string" },
    clientId: { type: "string" },
    workspaceId: { type: "string" },
    memoryIds: { type: "array", items: { type: "string" } },
  },
  required: ["operation"],
} as const

const agent: AgentDefinition = defineAgent({
  description:
    "Retrieve, record, or onboard Client Memory. Returns structured memory results without mutating Request lifecycle.",
  model: anthropic("claude-opus-4-8"),
  outputSchema: memoryOutputSchema,
})

export default agent
