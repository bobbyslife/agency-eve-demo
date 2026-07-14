import { beforeEach, describe, expect, it, vi } from "vitest"
import memoryAdminChannel from "../../../agent/channels/admin-memory"
import * as memoryStore from "../../../src/memory/store"
import { createMockRequest, dispatch, findRoute } from "./test-utils"

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    PROPAGANDA_ADMIN_USER_IDS: "",
  } as Record<string, string | undefined>,
}))

vi.mock("../../../src/env", () => ({
  env: mockEnv,
}))

vi.mock("../../../src/permissions/admin", () => ({
  createCompositeAdminResolver: vi.fn(() => ({
    isAdmin: vi.fn(async (userId: string) => userId === "U-ADMIN-1"),
  })),
  createDbAdminStore: vi.fn(),
}))

vi.mock("../../../src/memory/store", () => ({
  deleteMemory: vi.fn(),
  getMemoryById: vi.fn(),
  listMemoryForClient: vi.fn(),
  updateMemory: vi.fn(),
}))

describe("Memory Admin channel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-ADMIN-1"
  })

  it("rejects requests without x-agency-actor header", async () => {
    const req = createMockRequest("GET", "/admin/clients/client-1/memory")
    const res = await dispatch(
      findRoute(memoryAdminChannel, "GET", "/admin/clients/client-1/memory"),
      req,
    )

    expect(res.status).toBe(403)
  })

  it("lists memory for a client", async () => {
    vi.mocked(memoryStore.listMemoryForClient).mockResolvedValue([])

    const req = createMockRequest("GET", "/admin/clients/client-1/memory", {
      headers: { "x-agency-actor": "U-ADMIN-1" },
    })
    const res = await dispatch(
      findRoute(memoryAdminChannel, "GET", "/admin/clients/client-1/memory"),
      req,
    )
    const body = (await res.json()) as { memory?: unknown[] }

    expect(res.status).toBe(200)
    expect(body.memory).toEqual([])
    expect(memoryStore.listMemoryForClient).toHaveBeenCalledWith("client-1")
  })

  it("updates a memory record", async () => {
    vi.mocked(memoryStore.updateMemory).mockResolvedValue(undefined)

    const req = createMockRequest("PUT", "/admin/memory/mem-1", {
      headers: { "x-agency-actor": "U-ADMIN-1", "content-type": "application/json" },
      body: { content: "Updated content" },
    })
    const res = await dispatch(findRoute(memoryAdminChannel, "PUT", "/admin/memory/mem-1"), req)
    const body = (await res.json()) as { ok?: boolean }

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(memoryStore.updateMemory).toHaveBeenCalledWith("U-ADMIN-1", "mem-1", {
      content: "Updated content",
    })
  })

  it("deletes a memory record", async () => {
    vi.mocked(memoryStore.deleteMemory).mockResolvedValue(undefined)

    const req = createMockRequest("DELETE", "/admin/memory/mem-1", {
      headers: { "x-agency-actor": "U-ADMIN-1" },
    })
    const res = await dispatch(findRoute(memoryAdminChannel, "DELETE", "/admin/memory/mem-1"), req)
    const body = (await res.json()) as { ok?: boolean }

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(memoryStore.deleteMemory).toHaveBeenCalledWith("U-ADMIN-1", "mem-1")
  })
})
