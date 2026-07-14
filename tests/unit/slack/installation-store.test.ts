import { describe, expect, it } from "vitest"
import { WorkspaceId } from "../../../src/shared/types"
import { getSlackTokenForWorkspace } from "../../../src/slack/messenger"
import { createFakeInstallationStore } from "../../helpers/fake-installation-store"

describe("InstallationStore", () => {
  it("round-trips a saved install", async () => {
    const { store } = createFakeInstallationStore()

    await store.saveInstall({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-token",
      botUserId: "U-BOT",
      scopes: ["chat:write", "im:write"],
    })

    const install = await store.getInstall("T-WORKSPACE")

    expect(install).not.toBeNull()
    expect(install?.teamId).toBe("T-WORKSPACE")
    expect(install?.botToken).toBe("xoxb-token")
    expect(install?.botUserId).toBe("U-BOT")
    expect(install?.scopes).toEqual(["chat:write", "im:write"])
    expect(install?.installedAt).toBeInstanceOf(Date)
  })

  it("returns null for an unknown team", async () => {
    const { store } = createFakeInstallationStore()

    expect(await store.getInstall("T-UNKNOWN")).toBeNull()
  })

  it("upserts (replaces) on re-install rather than duplicating", async () => {
    const { store, installs } = createFakeInstallationStore()

    await store.saveInstall({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-old",
      botUserId: "U-OLD",
      scopes: ["chat:write"],
    })
    await store.saveInstall({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-new",
      botUserId: "U-NEW",
      scopes: ["chat:write", "im:write"],
    })

    expect(installs.size).toBe(1)
    const install = await store.getInstall("T-WORKSPACE")
    expect(install?.botToken).toBe("xoxb-new")
    expect(install?.botUserId).toBe("U-NEW")
    expect(install?.scopes).toEqual(["chat:write", "im:write"])
  })
})

describe("getSlackTokenForWorkspace", () => {
  it("returns the stored bot token for an installed workspace", async () => {
    const { store } = createFakeInstallationStore()
    await store.saveInstall({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-resolved",
      botUserId: "U-BOT",
      scopes: ["chat:write"],
    })

    const token = await getSlackTokenForWorkspace(WorkspaceId("T-WORKSPACE"), store)

    expect(token).toBe("xoxb-resolved")
  })

  it("returns null for a workspace with no install on record", async () => {
    const { store } = createFakeInstallationStore()

    const token = await getSlackTokenForWorkspace(WorkspaceId("T-UNKNOWN"), store)

    expect(token).toBeNull()
  })
})
