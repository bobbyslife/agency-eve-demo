import { defineDynamic, defineTool } from "eve/tools"
import { z } from "zod"
import { getRelevantMemory, saveMemory } from "../../src/memory/store.js"
import { ClientId as makeClientId } from "../../src/shared/types.js"
import { resolveSessionClientId } from "../lib/session-client.js"

/**
 * Client Memory bound to the session's resolved client.
 *
 * The client id is injected from session context, never accepted from the
 * model — this removes the failure mode where the model mis-copies a long
 * UUID into a tool call. The model only describes what to remember or recall.
 */

// Model-facing contract. Note there is intentionally no `clientId` field.
const clientMemoryInputSchema = {
  type: "object",
  properties: {
    operation: { type: "string", enum: ["record", "retrieve"] },
    content: { type: "string", description: "The fact to remember (record only)." },
    query: { type: "string", description: "What to search memory for (retrieve only)." },
    source: { type: "string", description: "Where the fact came from (record only)." },
    limit: { type: "number", description: "Max snippets to return (retrieve only)." },
  },
  required: ["operation"],
} as const

const clientMemoryInputParser = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("record"),
    content: z.string().min(1),
    source: z.string().optional(),
  }),
  z.object({
    operation: z.literal("retrieve"),
    query: z.string().min(1),
    limit: z.number().optional(),
  }),
])

export default defineDynamic({
  events: {
    "session.started": async () => {
      const clientId = await resolveSessionClientId()
      // No resolved client → expose no tool, so the model cannot record or
      // retrieve memory (and cannot fall back to inventing an id).
      if (!clientId) {
        return null
      }

      return defineTool({
        description:
          "Remember or recall facts about the current client. The client is already resolved from the session — never pass or mention a client id.",
        inputSchema: clientMemoryInputSchema,
        async execute(input) {
          const parsed = clientMemoryInputParser.parse(input)

          if (parsed.operation === "record") {
            const memoryId = await saveMemory({
              clientId: makeClientId(clientId),
              content: parsed.content,
              source: parsed.source ?? "conversation.confirmed",
            })
            return { operation: "record", memoryId }
          }

          const snippets = await getRelevantMemory(
            makeClientId(clientId),
            parsed.query,
            parsed.limit ?? 5,
          )
          return { operation: "retrieve", snippets }
        },
      })
    },
  },
})
