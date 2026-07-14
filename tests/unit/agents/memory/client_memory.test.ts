import { beforeEach, describe, expect, it, vi } from "vitest"
import { resolveSessionClientId } from "../../../../agent/lib/session-client"
import clientMemoryDynamic from "../../../../agent/tools/client_memory"
import { getRelevantMemory, saveMemory } from "../../../../src/memory/store"

vi.mock("../../../../agent/lib/session-client", () => ({
  resolveSessionClientId: vi.fn(),
}))

vi.mock("../../../../src/memory/store", () => ({
  getRelevantMemory: vi.fn(),
  saveMemory: vi.fn(),
}))

const RESOLVED_CLIENT_ID = "277b37d4-52c0-4389-8f6e-f0e0a7f7e0f0"

type BoundTool = { execute: (input: unknown, ctx: unknown) => Promise<unknown> }

async function resolveTool(): Promise<BoundTool | null> {
  const resolver = clientMemoryDynamic.events["session.started"]
  if (!resolver) throw new Error("session.started resolver missing")
  const resolved = await resolver({} as never, {} as never)
  return resolved as BoundTool | null
}

describe("client_memory bound tool", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("records using the session-resolved clientId, which the model never supplies", async () => {
    vi.mocked(resolveSessionClientId).mockResolvedValue(RESOLVED_CLIENT_ID)
    vi.mocked(saveMemory).mockResolvedValue("mem-1" as never)

    const tool = await resolveTool()
    if (!tool) {
      throw new Error("expected a tool with execute")
    }

    const result = await tool.execute(
      {
        operation: "record",
        content: "Client wants a hackathon in NYC.",
      },
      {},
    )

    expect(vi.mocked(saveMemory).mock.calls[0]?.[0]?.clientId).toBe(RESOLVED_CLIENT_ID)
    expect(result).toEqual({ operation: "record", memoryId: "mem-1" })
  })

  it("retrieves scoped to the resolved clientId", async () => {
    vi.mocked(resolveSessionClientId).mockResolvedValue(RESOLVED_CLIENT_ID)
    vi.mocked(getRelevantMemory).mockResolvedValue([])

    const tool = await resolveTool()
    if (!tool) {
      throw new Error("expected a tool with execute")
    }

    await tool.execute({ operation: "retrieve", query: "hackathon" }, {})

    expect(vi.mocked(getRelevantMemory).mock.calls[0]?.[0]).toBe(RESOLVED_CLIENT_ID)
  })

  it("exposes no tool when no client can be resolved, so memory cannot be fabricated", async () => {
    vi.mocked(resolveSessionClientId).mockResolvedValue(null)

    const tool = await resolveTool()

    expect(tool).toBeNull()
    expect(saveMemory).not.toHaveBeenCalled()
  })
})
