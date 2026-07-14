import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  type ProcessSlackEventDependencies,
  processSlackEvent,
} from "../../../agent/channels/slack-self-hosted"
import type { SlackInstallation } from "../../../src/slack/installation-store"
import type { SlackEventPayload } from "../../../src/slack/types"

/**
 * Routing tests for the `member_joined_channel` branch: when Agency itself is
 * added to a channel, `processSlackEvent` hands off to `onBotJoinedChannel`
 * (which posts the onboarding welcome). A join by anyone else is ignored, and
 * the join event never reaches the message-intake path. All deps are injected
 * fakes — no DB, no Slack API.
 */

const TEAM_ID = "T-CLIENT"
const BOT_USER_ID = "U-BOT"
const CHANNEL_ID = "C-NEW"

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

function makeDeps(
  overrides: Partial<ProcessSlackEventDependencies> = {},
): ProcessSlackEventDependencies {
  return {
    claimEvent: vi.fn().mockResolvedValue(true),
    getInstall: vi.fn().mockResolvedValue(makeInstall()),
    runChannelIntake: vi.fn().mockResolvedValue(undefined),
    setSuggestedPrompts: vi.fn().mockResolvedValue(undefined),
    onBotJoinedChannel: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function memberJoinedPayload(overrides: Record<string, unknown> = {}): SlackEventPayload {
  return {
    type: "event_callback",
    team_id: TEAM_ID,
    event_id: "Ev-join-1",
    event: {
      type: "member_joined_channel",
      team: TEAM_ID,
      channel: CHANNEL_ID,
      channel_type: "channel",
      user: BOT_USER_ID,
      inviter: "U-INVITER",
      ...overrides,
    },
  } as SlackEventPayload
}

describe("processSlackEvent — member_joined_channel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("welcomes the channel when Agency itself is added", async () => {
    const deps = makeDeps()

    await processSlackEvent(memberJoinedPayload(), deps)

    expect(deps.onBotJoinedChannel).toHaveBeenCalledTimes(1)
    expect(deps.onBotJoinedChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        teamId: TEAM_ID,
        channelId: CHANNEL_ID,
        inviterUserId: "U-INVITER",
      }),
    )
    // A join event is never a message — it must not reach intake.
    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("does not welcome when a bot join delivery is missing its channel id", async () => {
    const deps = makeDeps()

    await processSlackEvent(memberJoinedPayload({ channel: undefined }), deps)

    expect(deps.onBotJoinedChannel).not.toHaveBeenCalled()
  })

  it("ignores a join by anyone other than the bot", async () => {
    const deps = makeDeps()

    await processSlackEvent(memberJoinedPayload({ user: "U-HUMAN" }), deps)

    expect(deps.onBotJoinedChannel).not.toHaveBeenCalled()
    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("does not welcome twice for a duplicate delivery (event already claimed)", async () => {
    const deps = makeDeps({ claimEvent: vi.fn().mockResolvedValue(false) })

    await processSlackEvent(memberJoinedPayload(), deps)

    expect(deps.onBotJoinedChannel).not.toHaveBeenCalled()
  })

  it("drops the join when no install is on record for the team", async () => {
    const deps = makeDeps({ getInstall: vi.fn().mockResolvedValue(null) })

    await processSlackEvent(memberJoinedPayload(), deps)

    expect(deps.onBotJoinedChannel).not.toHaveBeenCalled()
  })
})
