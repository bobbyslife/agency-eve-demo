import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import { getDb } from "../../../src/db/client"
import {
  findBriefByRequestId,
  type SaveConfirmedBriefResult,
  saveConfirmedBrief,
} from "../../../src/intake/brief"
import { RequestId } from "../../../src/shared/types"

vi.mock("../../../src/db/client", () => ({
  getDb: vi.fn(),
}))

interface MockDb {
  insert: Mock
  select: Mock
}

function createMockDb(): MockDb {
  const returning = vi.fn(() => Promise.resolve([]))
  const onConflictDoNothing = vi.fn(() => ({ returning }))
  const insertValues = vi.fn(() => ({
    onConflictDoNothing,
  }))
  const insert = vi.fn(() => ({
    values: insertValues,
  }))

  const selectFromWhereLimit = vi.fn(() => Promise.resolve([]))
  const selectFromWhere = vi.fn(() => ({
    limit: selectFromWhereLimit,
  }))
  const selectFrom = vi.fn(() => ({
    where: selectFromWhere,
  }))
  const select = vi.fn(() => ({
    from: selectFrom,
  }))

  return {
    insert,
    select,
  }
}

function mockDb(db: MockDb): void {
  vi.mocked(getDb).mockReturnValue(db as never)
}

describe("saveConfirmedBrief", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("persists a Brief and returns it with an id", async () => {
    const db = createMockDb()
    const requestId = RequestId("req-123")
    const now = new Date()

    const returning = vi.fn(() =>
      Promise.resolve([
        {
          id: "brief-1",
          requestId: requestId as string,
          goal: "Landing page redesign",
          serviceCategory: null,
          deliverables: null,
          deadline: null,
          budgetSignal: null,
          references: [],
          constraints: [],
          confirmedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ]),
    )
    db.insert.mockReturnValue({
      values: vi.fn(() => ({ onConflictDoNothing: () => ({ returning }) })),
    })

    mockDb(db)

    const result = (await saveConfirmedBrief(requestId, {
      goal: "Landing page redesign",
    })) as SaveConfirmedBriefResult

    expect(result.isNew).toBe(true)
    expect(result.brief.id).toBeDefined()
    expect(result.brief.requestId).toBe(requestId)
    expect(result.brief.goal).toBe("Landing page redesign")
    expect(result.brief.confirmedAt).toEqual(now)
  })

  it("throws when insert returns no row and no existing Brief is found", async () => {
    const db = createMockDb()
    db.insert.mockReturnValue({
      values: vi.fn(() => ({
        onConflictDoNothing: () => ({
          returning: vi.fn(() => Promise.resolve([])),
        }),
      })),
    })
    db.select.mockReturnValue({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })
    mockDb(db)

    await expect(saveConfirmedBrief(RequestId("req-123"), { goal: "x" })).rejects.toThrow(
      "Failed to save Brief",
    )
  })

  it("returns the existing Brief when another turn already confirmed", async () => {
    const db = createMockDb()
    const now = new Date()

    db.insert.mockReturnValue({
      values: vi.fn(() => ({
        onConflictDoNothing: () => ({
          returning: vi.fn(() => Promise.resolve([])),
        }),
      })),
    })
    db.select.mockReturnValue({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() =>
            Promise.resolve([
              {
                id: "brief-existing",
                requestId: "req-123",
                goal: "Existing brief",
                serviceCategory: null,
                deliverables: null,
                deadline: null,
                budgetSignal: null,
                references: [],
                constraints: [],
                confirmedAt: now,
                createdAt: now,
                updatedAt: now,
              },
            ]),
          ),
        })),
      })),
    })
    mockDb(db)

    const result = (await saveConfirmedBrief(RequestId("req-123"), {
      goal: "x",
    })) as SaveConfirmedBriefResult

    expect(result.isNew).toBe(false)
    expect(result.brief.id).toBe("brief-existing")
    expect(result.brief.goal).toBe("Existing brief")
  })
})

describe("findBriefByRequestId", () => {
  it("returns undefined when no brief exists", async () => {
    const db = createMockDb()
    db.select.mockReturnValue({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })
    mockDb(db)

    const found = await findBriefByRequestId(RequestId("req-123"))
    expect(found).toBeUndefined()
  })
})
