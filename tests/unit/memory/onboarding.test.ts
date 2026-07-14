import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import * as schema from "../../../src/db/schema"
import { runOnboardingScan } from "../../../src/memory/onboarding"
import { MemoryId } from "../../../src/shared/types"

const { getDbMock, logMock, saveMemoryMock, researchCompanyMock } = vi.hoisted(() => ({
  getDbMock: vi.fn(),
  logMock: vi.fn(),
  saveMemoryMock: vi.fn(),
  researchCompanyMock: vi.fn(),
}))

vi.mock("../../../src/db/client", () => ({
  getDb: getDbMock,
}))

vi.mock("../../../src/audit/logger", () => ({
  log: logMock,
}))

vi.mock("../../../src/memory/store", () => ({
  saveMemory: saveMemoryMock,
}))

vi.mock("../../../src/memory/research", () => ({
  researchCompany: researchCompanyMock,
}))

interface FakeDb {
  insert: Mock
  insertValues: Mock
  onConflictDoUpdate: Mock
  workspaceReturning: Mock
  select: Mock
  selectFromWhereLimit: Mock
}

function createFakeDb(_options?: { existingWorkspace?: boolean }): FakeDb {
  const selectFromWhereLimit = vi.fn(() => Promise.resolve([]))
  const workspaceReturning = vi.fn(() => Promise.resolve([{ id: "ws-1", clientId: "client-1" }]))
  const onConflictDoUpdate = vi.fn(() => ({
    returning: workspaceReturning,
  }))
  const insertValues = vi.fn(() => {
    const callCount = insertValues.mock.calls.length
    if (callCount === 1) {
      return {
        returning: vi.fn(() => Promise.resolve([{ id: "client-1" }])),
        onConflictDoUpdate,
      }
    }

    return {
      returning: workspaceReturning,
      onConflictDoUpdate,
    }
  })

  return {
    insert: vi.fn((_table?: unknown) => ({
      values: insertValues,
    })),
    insertValues,
    onConflictDoUpdate,
    workspaceReturning,
    select: vi.fn((_cols?: unknown) => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(() => {
          if (table === schema.clientMemory) {
            return Promise.resolve([])
          }
          return {
            limit: selectFromWhereLimit,
          }
        }),
      })),
    })),
    selectFromWhereLimit,
  }
}

describe("Onboarding Scan", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    saveMemoryMock.mockResolvedValue(MemoryId("mem-1"))
    researchCompanyMock.mockResolvedValue([
      {
        summary: "Acme makes anvils.",
        sourceUrl: "https://acme.example.com",
        confidence: "medium",
      },
    ])
  })

  it("derives a candidate Client identity from Slack team name", async () => {
    const fakeDb = createFakeDb()
    getDbMock.mockReturnValue(fakeDb as never)

    const result = await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      slackDomain: "acme.example.com",
      installedByUserId: "U123",
    })

    expect(result.clientId).toBe("client-1")
    expect(result.workspaceId).toBe("ws-1")

    expect(fakeDb.insert).toHaveBeenCalledWith(schema.clients)
    expect(fakeDb.insert).toHaveBeenCalledWith(schema.clientWorkspaces)
    expect(fakeDb.onConflictDoUpdate).toHaveBeenCalledWith({
      target: schema.clientWorkspaces.slackWorkspaceId,
      set: {
        slackTeamName: "Acme Corp",
      },
    })

    expect(saveMemoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: "client-1",
        content: expect.stringContaining("Acme Corp"),
        source: "slack.workspace.metadata",
      }),
    )
  })

  it("marks the new Client as needing verification", async () => {
    const fakeDb = createFakeDb()
    getDbMock.mockReturnValue(fakeDb as never)

    await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      installedByUserId: "U123",
    })

    expect(fakeDb.insert).toHaveBeenCalledWith(schema.clients)
    expect(fakeDb.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        verified: false,
        needsVerification: true,
      }),
    )
  })

  it("stores web research findings with source attribution", async () => {
    const fakeDb = createFakeDb()
    getDbMock.mockReturnValue(fakeDb as never)

    await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      slackDomain: "acme.example.com",
      installedByUserId: "U123",
    })

    expect(researchCompanyMock).toHaveBeenCalledWith({
      companyName: "Acme Corp",
      domain: "acme.example.com",
    })
    expect(saveMemoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: "client-1",
        content: "Acme makes anvils.",
        source: "web.search",
        sourceUrl: "https://acme.example.com",
      }),
    )
  })

  it("is idempotent when the workspace already exists", async () => {
    const fakeDb = createFakeDb({ existingWorkspace: true })
    fakeDb.selectFromWhereLimit.mockResolvedValue([
      { id: "ws-existing", clientId: "client-existing" },
    ])
    getDbMock.mockReturnValue(fakeDb as never)

    const result = await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      installedByUserId: "U123",
    })

    expect(result.clientId).toBe("client-existing")
    expect(result.workspaceId).toBe("ws-existing")
    expect(fakeDb.insert).not.toHaveBeenCalled()
    expect(saveMemoryMock).not.toHaveBeenCalled()
  })

  it("uses the existing workspace owner when the upsert conflicts", async () => {
    const fakeDb = createFakeDb()
    fakeDb.onConflictDoUpdate.mockImplementation(() => ({
      returning: vi.fn(() => Promise.resolve([{ id: "ws-1", clientId: "client-existing" }])),
    }))
    getDbMock.mockReturnValue(fakeDb as never)

    const result = await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      installedByUserId: "U123",
    })

    expect(fakeDb.onConflictDoUpdate).toHaveBeenCalledWith({
      target: schema.clientWorkspaces.slackWorkspaceId,
      set: {
        slackTeamName: "Acme Corp",
      },
    })
    expect(result.clientId).toBe("client-existing")
    expect(saveMemoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: "client-existing",
      }),
    )
    expect(logMock).toHaveBeenCalledWith(
      "U123",
      "client.onboarding_scan_completed",
      "client",
      "client-existing",
      expect.objectContaining({
        workspaceId: "ws-1",
      }),
    )
  })

  it("logs an audit entry when the scan completes", async () => {
    const fakeDb = createFakeDb()
    getDbMock.mockReturnValue(fakeDb as never)

    await runOnboardingScan({
      slackWorkspaceId: "T123",
      slackTeamName: "Acme Corp",
      installedByUserId: "U123",
    })

    expect(logMock).toHaveBeenCalledWith(
      "U123",
      "client.onboarding_scan_completed",
      "client",
      "client-1",
      expect.objectContaining({
        workspaceId: "ws-1",
        slackWorkspaceId: "T123",
        memoryCount: expect.any(Number),
      }),
    )
  })
})
