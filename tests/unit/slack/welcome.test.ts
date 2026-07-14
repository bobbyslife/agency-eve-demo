import { describe, expect, it, vi } from "vitest"
import { ClientId, RequestId, WorkspaceId } from "../../../src/shared/types"
import type { SlackInstallation } from "../../../src/slack/installation-store"
import {
  buildWelcomeBlocks,
  type ChannelWelcomeDeps,
  sendChannelWelcomeIfOnboardingPending,
  WELCOME_FALLBACK_TEXT,
} from "../../../src/slack/welcome"

const TEAM_ID = "T-CLIENT"
const CHANNEL_ID = "C-NEW"
const BOT_USER_ID = "U-BOT"
const INVITER_ID = "U-INVITER"
const WELCOME_TS = "1710000000.000100"

function makeInstall(overrides: Partial<SlackInstallation> = {}): SlackInstallation {
  return {
    teamId: TEAM_ID,
    botToken: "xoxb-fake",
    botUserId: BOT_USER_ID,
    scopes: ["chat:write", "channels:history"],
    installedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<ChannelWelcomeDeps> = {}): ChannelWelcomeDeps {
  return {
    resolveClientWorkspace: vi.fn().mockResolvedValue({
      workspaceId: WorkspaceId("w-uuid"),
      clientId: ClientId("client-1"),
    }),
    getOnboardingStatus: vi.fn().mockResolvedValue(false),
    postMessage: vi.fn().mockResolvedValue({ messageId: WELCOME_TS }),
    createRequest: vi.fn().mockResolvedValue(RequestId("req-welcome")),
    ...overrides,
  }
}

function input(
  overrides: Partial<Parameters<typeof sendChannelWelcomeIfOnboardingPending>[0]> = {},
) {
  return {
    teamId: TEAM_ID,
    channelId: CHANNEL_ID,
    inviterUserId: INVITER_ID,
    install: makeInstall(),
    ...overrides,
  }
}

describe("sendChannelWelcomeIfOnboardingPending", () => {
  it("posts the welcome and anchors onboarding on its thread when not onboarded", async () => {
    const deps = makeDeps()

    await sendChannelWelcomeIfOnboardingPending(input(), deps)

    expect(deps.resolveClientWorkspace).toHaveBeenCalledWith(WorkspaceId(TEAM_ID))
    expect(deps.getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-1"))
    expect(deps.postMessage).toHaveBeenCalledTimes(1)
    const postArg = vi.mocked(deps.postMessage).mock.calls[0]?.[0]
    expect(postArg).toMatchObject({
      channelId: CHANNEL_ID,
      text: WELCOME_FALLBACK_TEXT,
      // Posts with the workspace's own bot token, never the global env token.
      token: "xoxb-fake",
    })
    // The welcome tags the inviter so onboarding is addressed to them.
    expect(JSON.stringify((postArg as { blocks?: unknown[] }).blocks)).toContain(`<@${INVITER_ID}>`)

    // Anchors a Request on the welcome message's thread so an in-thread reply
    // continues onboarding.
    expect(deps.createRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: WorkspaceId("w-uuid"),
        channelId: CHANNEL_ID,
        threadId: WELCOME_TS,
        userId: INVITER_ID,
      }),
    )
  })

  it("stays quiet (no welcome, no anchor) when the org has already onboarded", async () => {
    const deps = makeDeps({ getOnboardingStatus: vi.fn().mockResolvedValue(true) })

    await sendChannelWelcomeIfOnboardingPending(input(), deps)

    expect(deps.postMessage).not.toHaveBeenCalled()
    expect(deps.createRequest).not.toHaveBeenCalled()
  })

  it("skips the anchor when the welcome post returns no message ts", async () => {
    const deps = makeDeps({ postMessage: vi.fn().mockResolvedValue({}) })

    await sendChannelWelcomeIfOnboardingPending(input(), deps)

    expect(deps.postMessage).toHaveBeenCalledTimes(1)
    expect(deps.createRequest).not.toHaveBeenCalled()
  })

  it("falls back to a system requester when no inviter is known", async () => {
    const deps = makeDeps()

    await sendChannelWelcomeIfOnboardingPending(
      { teamId: TEAM_ID, channelId: CHANNEL_ID, install: makeInstall() },
      deps,
    )

    expect(deps.createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "system:welcome" }),
    )
  })
})

describe("buildWelcomeBlocks", () => {
  it("explains the product and renders a clickable @Agency mention", () => {
    const json = JSON.stringify(buildWelcomeBlocks(BOT_USER_ID))

    expect(json).toContain(`<@${BOT_USER_ID}>`)
    expect(json).toContain("Agency")
    expect(json).toContain("three quote options")
  })

  it("tags the inviter and asks them to reply in-thread to start", () => {
    const json = JSON.stringify(buildWelcomeBlocks(BOT_USER_ID, INVITER_ID))

    expect(json).toContain(`<@${INVITER_ID}>`)
    expect(json).toContain("reply in this thread")
  })
})
