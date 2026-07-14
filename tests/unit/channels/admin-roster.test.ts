import { beforeEach, describe, expect, it, vi } from "vitest"
import rosterAdminChannel from "../../../agent/channels/admin-roster"
import { createMockRequest, dispatch, findRoute } from "./test-utils"

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    PROPAGANDA_ADMIN_USER_IDS: "U-BOOTSTRAP",
  } as Record<string, string | undefined>,
}))

vi.mock("../../../src/env", () => ({
  env: mockEnv,
}))

vi.mock("../../../src/db/client", () => ({
  getDb: vi.fn(),
}))

const listAdmins = vi.hoisted(() => vi.fn())
const addAdmin = vi.hoisted(() => vi.fn())
const removeAdmin = vi.hoisted(() => vi.fn())

vi.mock("../../../src/permissions/admin", () => ({
  createCompositeAdminResolver: vi.fn(() => ({
    isAdmin: vi.fn(async (userId: string) => userId === "U-BOOTSTRAP"),
  })),
  createDbAdminStore: vi.fn(() => ({
    listAdmins,
    addAdmin,
    removeAdmin,
  })),
}))

describe("Admin Roster channel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-BOOTSTRAP"
  })

  it("rejects requests without x-agency-actor header", async () => {
    const req = createMockRequest("GET", "/admin/admins")
    const res = await dispatch(findRoute(rosterAdminChannel, "GET", "/admin/admins"), req)

    expect(res.status).toBe(403)
  })

  it("rejects non-admin actors", async () => {
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-BOOTSTRAP"
    const req = createMockRequest("GET", "/admin/admins", {
      headers: { "x-agency-actor": "U-NOT-ADMIN" },
    })
    const res = await dispatch(findRoute(rosterAdminChannel, "GET", "/admin/admins"), req)

    expect(res.status).toBe(403)
  })

  it("lists admins for an admin", async () => {
    listAdmins.mockResolvedValue([{ id: "admin-1", userId: "U-BOOTSTRAP", label: null }])

    const req = createMockRequest("GET", "/admin/admins", {
      headers: { "x-agency-actor": "U-BOOTSTRAP" },
    })
    const res = await dispatch(findRoute(rosterAdminChannel, "GET", "/admin/admins"), req)
    const body = (await res.json()) as { admins?: unknown[] }

    expect(res.status).toBe(200)
    expect(body.admins).toHaveLength(1)
  })

  it("adds an admin for an admin", async () => {
    addAdmin.mockResolvedValue("admin-2")

    const req = createMockRequest("POST", "/admin/admins", {
      headers: { "x-agency-actor": "U-BOOTSTRAP", "content-type": "application/json" },
      body: { userId: "U-NEW-ADMIN", label: "Finance" },
    })
    const res = await dispatch(findRoute(rosterAdminChannel, "POST", "/admin/admins"), req)
    const body = (await res.json()) as { id?: string }

    expect(res.status).toBe(201)
    expect(body.id).toBe("admin-2")
    expect(addAdmin).toHaveBeenCalledWith("U-BOOTSTRAP", "U-NEW-ADMIN", "Finance")
  })

  it("removes an admin for an admin", async () => {
    removeAdmin.mockResolvedValue(undefined)

    const req = createMockRequest("DELETE", "/admin/admins", {
      headers: { "x-agency-actor": "U-BOOTSTRAP", "content-type": "application/json" },
      body: { userId: "U-OLD-ADMIN" },
    })
    const res = await dispatch(findRoute(rosterAdminChannel, "DELETE", "/admin/admins"), req)
    const body = (await res.json()) as { ok?: boolean }

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(removeAdmin).toHaveBeenCalledWith("U-BOOTSTRAP", "U-OLD-ADMIN")
  })
})
