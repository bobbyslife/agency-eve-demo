import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  type ProcessSlackEventDependencies,
  processSlackEvent,
  runFeedbackAction,
} from "../../../agent/channels/slack-self-hosted"
import type { ChannelIntakeInput } from "../../../src/slack/eve-channel"
import type { SlackInstallation } from "../../../src/slack/installation-store"
import { appendFeedbackButtonsToBlocks } from "../../../src/slack/messenger"
import type { SlackEventPayload } from "../../../src/slack/types"

/**
 * Routing tests for the self-hosted channel's single-stream event processor,
 * focused on slice 04 (untagged thread continuity). `runChannelIntake` is
 * injected as a fake so these stay pure unit tests — no DB, no Slack API. The
 * "drop unrelated chatter" and "terminal-state → follow-up" decisions live
 * inside `runChannelIntake` and are covered by `eve-channel.test.ts`; here we
 * assert that an untagged thread reply is forwarded to intake as a
 * `slack.thread.reply` anchored on the thread root.
 */

const TEAM_ID = "T-CLIENT"
const BOT_USER_ID = "U-BOT"
const THREAD_ROOT = "1710000000.000100"
const REPLY_TS = "1710000000.000200"

const mockChatAppendStream = vi.fn()
const mockChatPostMessage = vi.fn()
const mockChatStartStream = vi.fn()
const mockChatStopStream = vi.fn()
const mockChatUpdate = vi.fn()

vi.mock("@slack/web-api", () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    chat: {
      appendStream: mockChatAppendStream,
      postMessage: mockChatPostMessage,
      startStream: mockChatStartStream,
      stopStream: mockChatStopStream,
      update: mockChatUpdate,
    },
  })),
}))

function makeInstall(overrides: Partial<SlackInstallation> = {}): SlackInstallation {
  return {
    teamId: TEAM_ID,
    botToken: "xoxb-fake",
    botUserId: BOT_USER_ID,
    scopes: ["app_mentions:read", "channels:history"],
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

/** An untagged `message.channels` reply inside an existing thread. */
function threadReplyPayload(overrides: Record<string, unknown> = {}): SlackEventPayload {
  return {
    type: "event_callback",
    team_id: TEAM_ID,
    event_id: "Ev-thread-1",
    event: {
      type: "message",
      team: TEAM_ID,
      channel: "C-REQUESTS",
      channel_type: "channel",
      ts: REPLY_TS,
      thread_ts: THREAD_ROOT,
      user: "U-TEAMMATE",
      text: "We can confirm the scope.",
      event_ts: REPLY_TS,
      ...overrides,
    },
  } as SlackEventPayload
}

function directMessagePayload(overrides: Record<string, unknown> = {}): SlackEventPayload {
  return {
    type: "event_callback",
    team_id: TEAM_ID,
    event_id: "Ev-dm-1",
    event: {
      type: "message",
      team: TEAM_ID,
      channel: "D-AGENCY",
      channel_type: "im",
      ts: "1710000000.000500",
      user: "U-CLIENT",
      text: "Can you help with a launch brief?",
      event_ts: "1710000000.000500",
      ...overrides,
    },
  } as SlackEventPayload
}

function mentionPayload(overrides: Record<string, unknown> = {}): SlackEventPayload {
  return {
    type: "event_callback",
    team_id: TEAM_ID,
    event_id: "Ev-mention-1",
    event: {
      type: "message",
      team: TEAM_ID,
      channel: "C-REQUESTS",
      channel_type: "channel",
      ts: THREAD_ROOT,
      user: "U-CLIENT",
      text: `hey <@${BOT_USER_ID}> can you help`,
      event_ts: THREAD_ROOT,
      ...overrides,
    },
  } as SlackEventPayload
}

function firstIntakeInput(deps: ProcessSlackEventDependencies): ChannelIntakeInput {
  const call = vi.mocked(deps.runChannelIntake).mock.calls[0]
  if (!call) {
    throw new Error("runChannelIntake was not called")
  }
  return call[0]
}

describe("processSlackEvent — untagged thread continuity", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockChatUpdate.mockResolvedValue({ ok: true })
  })

  it("streams direct-message intake replies in the DM channel", async () => {
    const deps = makeDeps()
    mockChatStartStream.mockResolvedValue({ ok: true, ts: "stream-ts" })
    mockChatStopStream.mockResolvedValue({ ok: true, ts: "stream-ts" })

    await processSlackEvent(directMessagePayload(), deps)
    await firstIntakeInput(deps).reply("Hello **client**")

    expect(mockChatStartStream).toHaveBeenCalledWith({
      channel: "D-AGENCY",
      markdown_text: "Hello **client**",
      thread_ts: "D-AGENCY",
    })
    expect(mockChatStopStream).toHaveBeenCalledWith({ channel: "D-AGENCY", ts: "stream-ts" })
    expect(mockChatUpdate).toHaveBeenCalledWith({
      channel: "D-AGENCY",
      ts: "stream-ts",
      text: "Hello *client*",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "Hello *client*" } },
      ]),
    })
    expect(mockChatPostMessage).not.toHaveBeenCalled()
  })

  it("keeps channel mention intake replies on postMessage", async () => {
    const deps = makeDeps()
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "post-ts" })

    await processSlackEvent(mentionPayload(), deps)
    await firstIntakeInput(deps).reply("Hello **channel**")

    expect(mockChatPostMessage).toHaveBeenCalledWith({
      channel: "C-REQUESTS",
      text: "Hello *channel*",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "Hello *channel*" } },
      ]),
      thread_ts: THREAD_ROOT,
      reply_broadcast: false,
    })
    expect(mockChatStartStream).not.toHaveBeenCalled()
  })

  it("forwards an untagged thread reply to intake anchored on the thread root", async () => {
    const deps = makeDeps()

    await processSlackEvent(threadReplyPayload(), deps)

    expect(deps.runChannelIntake).toHaveBeenCalledTimes(1)
    expect(deps.runChannelIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "slack.thread.reply",
        surface: "channel",
        slackTeamId: TEAM_ID,
        slackChannelId: "C-REQUESTS",
        // Anchored on the thread root so the reply resolves the original Request,
        // not a fresh per-message thread.
        threadTs: THREAD_ROOT,
        messageTs: REPLY_TS,
        userId: "U-TEAMMATE",
        text: "We can confirm the scope.",
      }),
    )
  })

  it("continues the Request for a reply from a teammate who did not start it", async () => {
    const deps = makeDeps()

    await processSlackEvent(threadReplyPayload({ user: "U-DIFFERENT" }), deps)

    expect(deps.runChannelIntake).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "slack.thread.reply", userId: "U-DIFFERENT" }),
    )
  })

  it("does not re-run intake for a duplicate delivery (event already claimed)", async () => {
    const deps = makeDeps({ claimEvent: vi.fn().mockResolvedValue(false) })

    await processSlackEvent(threadReplyPayload(), deps)

    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("drops the event when no install is on record for the team", async () => {
    const deps = makeDeps({ getInstall: vi.fn().mockResolvedValue(null) })

    await processSlackEvent(threadReplyPayload(), deps)

    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("does not run intake on the bot's own thread reply", async () => {
    const deps = makeDeps()

    // A bot-authored message carries `bot_id`; the parser filters it so the
    // thread never loops on Agency's own posts.
    await processSlackEvent(threadReplyPayload({ bot_id: "B-999", user: undefined }), deps)

    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("sets suggested prompts when the Slack app messages tab opens", async () => {
    const deps = makeDeps()

    await processSlackEvent(
      {
        type: "event_callback",
        team_id: TEAM_ID,
        event_id: "Ev-home-messages",
        event: {
          type: "app_home_opened",
          team: TEAM_ID,
          channel: "D-AGENCY",
          user: "U-CLIENT",
          tab: "messages",
          event_ts: "1710000000.000300",
        },
      },
      deps,
    )

    expect(deps.setSuggestedPrompts).toHaveBeenCalledTimes(1)
    expect(deps.setSuggestedPrompts).toHaveBeenCalledWith({
      channelId: "D-AGENCY",
      prompts: expect.arrayContaining([
        expect.objectContaining({ title: expect.any(String), message: expect.any(String) }),
      ]),
      token: "xoxb-fake",
    })
    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })

  it("does not set suggested prompts for non-message app home tabs", async () => {
    const deps = makeDeps()

    await processSlackEvent(
      {
        type: "event_callback",
        team_id: TEAM_ID,
        event_id: "Ev-home-home",
        event: {
          type: "app_home_opened",
          team: TEAM_ID,
          channel: "D-AGENCY",
          user: "U-CLIENT",
          tab: "home",
          event_ts: "1710000000.000400",
        },
      },
      deps,
    )

    expect(deps.setSuggestedPrompts).not.toHaveBeenCalled()
    expect(deps.runChannelIntake).not.toHaveBeenCalled()
  })
})

describe("runFeedbackAction", () => {
  it("logs feedback context without throwing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {})

    await expect(
      runFeedbackAction({
        channelId: "C-CLIENT",
        messageTs: "1710000000.000100",
        userId: "U-CLIENT",
        value: "negative",
      }),
    ).resolves.toBeUndefined()

    expect(info).toHaveBeenCalledWith("Slack interactivity: feedback received", {
      channelId: "C-CLIENT",
      messageTs: "1710000000.000100",
      userId: "U-CLIENT",
      value: "negative",
    })
    info.mockRestore()
  })
})
