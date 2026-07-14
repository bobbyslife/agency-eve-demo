import { describe, expect, it, vi } from "vitest"
import * as schema from "../../../src/db/schema"
import { NotFoundError } from "../../../src/shared/errors"
import { ClientId } from "../../../src/shared/types"

const { getDbMock } = vi.hoisted(() => ({
  getDbMock: vi.fn(),
}))

vi.mock("../../../src/db/client", () => ({
  getDb: getDbMock,
}))

function makeDb(selectRows: unknown[] = [], updateRows: unknown[] = [{ id: "client-1" }]) {
  const set = vi.fn(() => ({
    where: vi.fn(() => ({
      returning: vi.fn(() => Promise.resolve(updateRows)),
    })),
  }))

  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve(selectRows)),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set,
    })),
    set,
  }
}

describe("client onboarding status", () => {
  it("getClientOnboardingStatus returns the stored value", async () => {
    const { getClientOnboardingStatus } = await import("../../../src/clients/onboarding")
    getDbMock.mockReturnValue(makeDb([{ onboardingCompleted: true }]))

    const result = await getClientOnboardingStatus(ClientId("client-1"))

    expect(result).toBe(true)
  })

  it("getClientOnboardingStatus throws NotFoundError when client is missing", async () => {
    const { getClientOnboardingStatus } = await import("../../../src/clients/onboarding")
    getDbMock.mockReturnValue(makeDb([]))

    await expect(getClientOnboardingStatus(ClientId("missing"))).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })

  it("markClientOnboardingCompleted updates the client", async () => {
    const { markClientOnboardingCompleted } = await import("../../../src/clients/onboarding")
    const db = makeDb([], [{ id: "client-1" }])
    getDbMock.mockReturnValue(db)

    await markClientOnboardingCompleted(ClientId("client-1"))

    expect(db.update).toHaveBeenCalledWith(schema.clients)
    expect(db.set).toHaveBeenCalledWith({
      onboardingCompleted: true,
      updatedAt: expect.any(Date),
    })
  })

  it("markClientOnboardingCompleted throws NotFoundError when client is missing", async () => {
    const { markClientOnboardingCompleted } = await import("../../../src/clients/onboarding")
    getDbMock.mockReturnValue(makeDb([], []))

    await expect(markClientOnboardingCompleted(ClientId("missing"))).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})
