import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    PROPAGANDA_ADMIN_USER_IDS: "",
    PROPAGANDA_ADMIN_USER_GROUP_ID: undefined,
    SLACK_BOT_TOKEN: undefined,
  } as Record<string, string | undefined>,
}))

vi.mock("../../../src/env", () => ({
  env: mockEnv,
}))

import { createAdminResolver, loadAdminIdentityConfig } from "../../../src/permissions/admin"
import {
  createDefaultPermissionsGuard,
  createPermissionsGuard,
} from "../../../src/permissions/guard"
import { UnauthorizedActionError } from "../../../src/shared/errors"

vi.mock("@slack/web-api", () => ({
  WebClient: vi.fn(),
}))

import { WebClient } from "@slack/web-api"

describe("Permissions Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = ""
    mockEnv["PROPAGANDA_ADMIN_USER_GROUP_ID"] = undefined
    mockEnv["SLACK_BOT_TOKEN"] = undefined
  })

  it("allows configured admin user IDs", async () => {
    const resolver = createAdminResolver({
      adminUserIds: ["U-ADMIN"],
      adminUserGroupId: undefined,
      slackToken: undefined,
    })
    const guard = createPermissionsGuard(resolver)

    await expect(guard.requireAdmin("U-ADMIN")).resolves.toBeUndefined()
    expect(await guard.isAdmin("U-ADMIN")).toBe(true)
  })

  it("rejects non-admin user IDs", async () => {
    const resolver = createAdminResolver({
      adminUserIds: ["U-ADMIN"],
      adminUserGroupId: undefined,
      slackToken: undefined,
    })
    const guard = createPermissionsGuard(resolver)

    await expect(guard.requireAdmin("U-NOT-ADMIN")).rejects.toBeInstanceOf(UnauthorizedActionError)
    expect(await guard.isAdmin("U-NOT-ADMIN")).toBe(false)
  })

  it("resolves admins from a configured Slack user group", async () => {
    const mockList = vi.fn().mockResolvedValue({ ok: true, users: ["U-GROUP-ADMIN"] })
    vi.mocked(WebClient).mockImplementation(
      () =>
        ({
          usergroups: { users: { list: mockList } },
        }) as unknown as WebClient,
    )

    const resolver = createAdminResolver({
      adminUserIds: [],
      adminUserGroupId: "S-GROUP",
      slackToken: "xoxb-test",
    })

    expect(await resolver.isAdmin("U-GROUP-ADMIN")).toBe(true)
    expect(await resolver.isAdmin("U-OUTSIDER")).toBe(false)
    expect(mockList).toHaveBeenCalledWith({ usergroup: "S-GROUP" })
  })

  it("loads config from environment variables", () => {
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-1,U-2"
    mockEnv["PROPAGANDA_ADMIN_USER_GROUP_ID"] = "S-GROUP"
    mockEnv["SLACK_BOT_TOKEN"] = "xoxb-test"

    const config = loadAdminIdentityConfig()

    expect(config.adminUserIds).toEqual(["U-1", "U-2"])
    expect(config.adminUserGroupId).toBe("S-GROUP")
    expect(config.slackToken).toBe("xoxb-test")
  })

  it("default guard reads environment config", async () => {
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-ENV-ADMIN"

    const guard = createDefaultPermissionsGuard()

    await expect(guard.requireAdmin("U-ENV-ADMIN")).resolves.toBeUndefined()
    await expect(guard.requireAdmin("U-OTHER")).rejects.toBeInstanceOf(UnauthorizedActionError)
  })
})
