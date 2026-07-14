import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  type AdminRecord,
  type AdminStore,
  createAdminResolver,
  createCompositeAdminResolver,
  createDbAdminStore,
} from "../../../src/permissions/admin"

const fakeAdminStore = (records: AdminRecord[] = []): AdminStore => ({
  listAdmins: vi.fn().mockResolvedValue(records),
  findAdminByUserId: vi.fn(async (userId) => records.find((r) => r.userId === userId)),
  addAdmin: vi.fn().mockResolvedValue("admin-id"),
  removeAdmin: vi.fn().mockResolvedValue(undefined),
})

describe("Composite Admin Resolver", () => {
  it("approves a user present in the database roster", async () => {
    const store = fakeAdminStore([
      {
        id: "db-admin-id",
        userId: "U-DB-ADMIN",
        label: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    const resolver = createCompositeAdminResolver(store, {
      adminUserIds: [],
      adminUserGroupId: undefined,
      slackToken: undefined,
    })

    expect(await resolver.isAdmin("U-DB-ADMIN")).toBe(true)
    expect(await resolver.isAdmin("U-OTHER")).toBe(false)
  })

  it("falls back to env-based user IDs when not in database", async () => {
    const store = fakeAdminStore([])

    const resolver = createCompositeAdminResolver(store, {
      adminUserIds: ["U-ENV-ADMIN"],
      adminUserGroupId: undefined,
      slackToken: undefined,
    })

    expect(await resolver.isAdmin("U-ENV-ADMIN")).toBe(true)
    expect(await resolver.isAdmin("U-OTHER")).toBe(false)
  })

  it("does not query Slack when a user is already approved in the database", async () => {
    const store = fakeAdminStore([
      {
        id: "db-admin-id",
        userId: "U-DB-ADMIN",
        label: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    const resolver = createCompositeAdminResolver(store, {
      adminUserIds: [],
      adminUserGroupId: "S-GROUP",
      slackToken: "xoxb-test",
    })

    expect(await resolver.isAdmin("U-DB-ADMIN")).toBe(true)
  })
})

describe("DB Admin Store", () => {
  const mockDb = {
    select: vi.fn(),
    insert: vi.fn(),
    delete: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns undefined when no admin matches", async () => {
    mockDb.select.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    })

    const store = createDbAdminStore(mockDb as never)
    const result = await store.findAdminByUserId("U-UNKNOWN")

    expect(result).toBeUndefined()
  })

  it("addAdmin is idempotent when admin already exists", async () => {
    const existing = {
      id: "existing-id",
      userId: "U-EXISTING",
      label: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    mockDb.select.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([existing]),
      }),
    })

    const store = createDbAdminStore(mockDb as never)
    const id = await store.addAdmin("U-BOOTSTRAP", "U-EXISTING")

    expect(id).toBe("existing-id")
    expect(mockDb.insert).not.toHaveBeenCalled()
  })
})

describe("Env-based Admin Resolver", () => {
  it("still resolves admins from config without database", async () => {
    const resolver = createAdminResolver({
      adminUserIds: ["U-LEGACY"],
      adminUserGroupId: undefined,
      slackToken: undefined,
    })

    expect(await resolver.isAdmin("U-LEGACY")).toBe(true)
    expect(await resolver.isAdmin("U-OTHER")).toBe(false)
  })
})
