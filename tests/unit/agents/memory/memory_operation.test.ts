import { beforeEach, describe, expect, it, vi } from "vitest"
import memoryOperation from "../../../../agent/subagents/memory/tools/memory_operation"
import { getRelevantMemory, saveMemory } from "../../../../src/memory/store"

vi.mock("../../../../src/memory/store", () => ({
  getRelevantMemory: vi.fn(),
  saveMemory: vi.fn(),
}))

vi.mock("../../../../src/memory/onboarding", () => ({
  runOnboardingScan: vi.fn(),
}))

const VALID_UUID = "11111111-2222-4333-8444-555555555555"

describe("memory_operation client UUID guard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("rejects a record with a non-UUID clientId without touching the store", async () => {
    await expect(
      memoryOperation.execute(
        {
          operation: "record",
          clientId: "Utkarsh",
          content: "Client wants a hackathon.",
        },
        {} as never,
      ),
    ).rejects.toThrow(/requires the resolved client UUID/)

    expect(saveMemory).not.toHaveBeenCalled()
  })

  it("rejects a retrieve with a non-UUID clientId without touching the store", async () => {
    await expect(
      memoryOperation.execute(
        {
          operation: "retrieve",
          clientId: "Utkarsh",
          query: "hackathon",
        },
        {} as never,
      ),
    ).rejects.toThrow(/requires the resolved client UUID/)

    expect(getRelevantMemory).not.toHaveBeenCalled()
  })

  it("passes a valid UUID through to the store on record", async () => {
    vi.mocked(saveMemory).mockResolvedValue("mem-1" as never)

    const result = await memoryOperation.execute(
      {
        operation: "record",
        clientId: VALID_UUID,
        content: "Client wants a hackathon.",
      },
      {} as never,
    )

    expect(saveMemory).toHaveBeenCalledOnce()
    expect(vi.mocked(saveMemory).mock.calls[0]?.[0]?.clientId).toBe(VALID_UUID)
    expect(result).toEqual({ operation: "record", memoryId: "mem-1" })
  })
})
