import { defineTool } from "eve/tools"
import { z } from "zod"
import { memoryToolInputSchema } from "../../../../src/agents/eve/schemas.js"
import { saveMemory } from "../../../../src/memory/store.js"
import { ClientId as makeClientId } from "../../../../src/shared/types.js"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertClientUuid(operation: string, clientId: string): void {
  if (!UUID_PATTERN.test(clientId)) {
    throw new Error(
      `record_onboarding_memory.${operation} requires the resolved client UUID, but received "${clientId}". ` +
        "Use the clientId provided in the command — never invent or guess one from the client's name.",
    )
  }
}

const recordOnboardingMemoryInputSchema = {
  type: "object",
  properties: {
    clientId: { type: "string" },
    content: { type: "string" },
    source: { type: "string" },
  },
  required: ["clientId", "content"],
} as const

const recordOnboardingMemoryInputParser = z.object({
  clientId: z.string(),
  content: z.string().min(1),
  source: z.string().optional(),
})

export default defineTool({
  description: "Record a fact learned during onboarding into Client Memory.",
  inputSchema: {
    ...memoryToolInputSchema,
    ...recordOnboardingMemoryInputSchema,
  },
  async execute(input) {
    const parsed = recordOnboardingMemoryInputParser.parse(input)
    assertClientUuid("record", parsed.clientId)

    const memoryId = await saveMemory({
      clientId: makeClientId(parsed.clientId),
      content: parsed.content,
      source: parsed.source ?? "client.onboarding.answer",
    })

    return { memoryId }
  },
})
