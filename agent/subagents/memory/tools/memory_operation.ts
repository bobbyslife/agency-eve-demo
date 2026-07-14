import { defineTool } from "eve/tools"
import { memoryToolInputParser, memoryToolInputSchema } from "../../../../src/agents/eve/schemas.js"
import { runOnboardingScan } from "../../../../src/memory/onboarding.js"
import { getRelevantMemory, saveMemory } from "../../../../src/memory/store.js"
import { ClientId as makeClientId, MemoryId as makeMemoryId } from "../../../../src/shared/types.js"

/**
 * Client ids are Postgres `uuid` columns. The model must never invent one —
 * it has to come from the resolved client identity injected into the session.
 * Guarding here turns a fabricated value (e.g. a person's name) into a clear,
 * actionable error instead of a raw `invalid input syntax for type uuid` leak.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertClientUuid(operation: string, clientId: string): void {
  if (!UUID_PATTERN.test(clientId)) {
    throw new Error(
      `memory_operation.${operation} requires the resolved client UUID, but received "${clientId}". ` +
        "Use the clientId provided in your session context — never invent or guess one from the client's name.",
    )
  }
}

export default defineTool({
  description: "Retrieve, record, or onboard Client Memory.",
  inputSchema: memoryToolInputSchema,
  async execute(input) {
    const parsed = memoryToolInputParser.parse(input)

    switch (parsed.operation) {
      case "retrieve": {
        assertClientUuid(parsed.operation, parsed.clientId)
        const snippets = await getRelevantMemory(
          makeClientId(parsed.clientId),
          parsed.query,
          parsed.limit ?? 5,
        )
        return {
          operation: "retrieve",
          snippets,
        }
      }

      case "record": {
        assertClientUuid(parsed.operation, parsed.clientId)
        const memoryId = await saveMemory({
          clientId: makeClientId(parsed.clientId),
          content: parsed.content,
          source: parsed.source ?? "subagent.memory.record",
          sourceUrl: parsed.sourceUrl,
        })
        return { operation: "record", memoryId }
      }

      case "onboard": {
        const result = await runOnboardingScan({
          slackWorkspaceId: parsed.slackWorkspaceId,
          ...(parsed.slackTeamName !== undefined ? { slackTeamName: parsed.slackTeamName } : {}),
          ...(parsed.slackDomain !== undefined ? { slackDomain: parsed.slackDomain } : {}),
          installedByUserId: parsed.installedByUserId,
        })
        return {
          operation: "onboard",
          clientId: result.clientId,
          workspaceId: result.workspaceId,
          memoryIds: result.memoryIds.map((id) => makeMemoryId(id)),
        }
      }

      default: {
        const _exhaustive: never = parsed
        throw new Error(`Unhandled memory operation: ${JSON.stringify(_exhaustive)}`)
      }
    }
  },
})
