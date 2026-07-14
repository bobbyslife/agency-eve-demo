import { WebClient } from "@slack/web-api"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { WorkspaceId } from "../../../src/shared/types"
import {
  appendFeedbackButtonsToBlocks,
  getSlackTokenForWorkspace,
  openDirectMessage,
  postMessage,
  SlackMessengerError,
  sendDirectMessage,
  sendThreadReply,
  setAssistantStatus,
  setAssistantSuggestedPrompts,
  streamDirectMessageReply,
} from "../../../src/slack/messenger"
import { createFakeInstallationStore } from "../../helpers/fake-installation-store"

const mockConversationsOpen = vi.fn()
const mockChatPostMessage = vi.fn()
const mockChatStartStream = vi.fn()
const mockChatAppendStream = vi.fn()
const mockChatStopStream = vi.fn()
const mockChatUpdate = vi.fn()
const mockAssistantSetStatus = vi.fn()
const mockApiCall = vi.fn()

vi.mock("@slack/web-api", () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    apiCall: mockApiCall,
    conversations: { open: mockConversationsOpen },
    chat: {
      appendStream: mockChatAppendStream,
      postMessage: mockChatPostMessage,
      startStream: mockChatStartStream,
      stopStream: mockChatStopStream,
      update: mockChatUpdate,
    },
    assistant: { threads: { setStatus: mockAssistantSetStatus } },
  })),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockChatUpdate.mockResolvedValue({ ok: true })
})

// `getClient` (used by openDirectMessage/sendEphemeral with no explicit token)
// resolves the bot token from the default install store. Stub that store so
// these tests stay pure and never touch a database.
vi.mock("../../../src/slack/installation-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/slack/installation-store")>()
  return {
    ...actual,
    getDefaultInstallationStore: () => ({
      async getInstall(teamId: string) {
        return {
          teamId,
          botToken: "xoxb-default",
          botUserId: "U-BOT",
          scopes: [] as readonly string[],
          installedAt: new Date(),
        }
      },
      async saveInstall() {},
    }),
  }
})

describe("openDirectMessage", () => {
  it("returns the DM channel id on success", async () => {
    mockConversationsOpen.mockResolvedValue({ ok: true, channel: { id: "D-123" } })

    const result = await openDirectMessage(WorkspaceId("T-123"), "U-123")

    expect(result).toEqual({ channelId: "D-123" })
    expect(mockConversationsOpen).toHaveBeenCalledWith({ users: "U-123" })
  })

  it("throws SlackMessengerError when Slack responds without a channel", async () => {
    mockConversationsOpen.mockResolvedValue({ ok: true, channel: undefined })

    await expect(openDirectMessage(WorkspaceId("T-123"), "U-123")).rejects.toBeInstanceOf(
      SlackMessengerError,
    )
  })

  it("throws SlackMessengerError when Slack responds not ok", async () => {
    mockConversationsOpen.mockResolvedValue({ ok: false, error: "invalid_auth" })

    await expect(openDirectMessage(WorkspaceId("T-123"), "U-123")).rejects.toBeInstanceOf(
      SlackMessengerError,
    )
  })
})

describe("sendDirectMessage", () => {
  it("posts a message to the event channel", async () => {
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "1234.56" })

    const event = {
      kind: "slack.direct_message" as const,
      workspaceId: WorkspaceId("T-123"),
      channelId: "D-123",
      channelType: "im" as const,
      threadId: "D-123",
      messageId: "1234567890.0001",
      userId: "U-123",
      text: "hello",
      timestamp: "1234567890.0001",
    }

    const result = await sendDirectMessage(event, "Reply")

    expect(result).toEqual({ ok: true, messageId: "1234.56" })
    expect(mockChatPostMessage).toHaveBeenCalledWith({
      channel: "D-123",
      text: "Reply",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "Reply" } },
      ]),
    })
  })

  it("converts Markdown bold to Slack mrkdwn before posting", async () => {
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "1234.56" })

    const event = {
      kind: "slack.mention" as const,
      workspaceId: WorkspaceId("T-123"),
      channelId: "C-123",
      channelType: "channel" as const,
      threadId: "1234567890.0001",
      messageId: "1234567890.0001",
      userId: "U-123",
      text: "hello",
      timestamp: "1234567890.0001",
    }

    await sendThreadReply(event, "**what:** landing page")

    expect(mockChatPostMessage).toHaveBeenCalledWith({
      channel: "C-123",
      text: "*what:* landing page",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "*what:* landing page" } },
      ]),
      thread_ts: "1234567890.0001",
      reply_broadcast: false,
    })
  })
})

describe("postMessage with a stored workspace token", () => {
  it("posts using the bot token resolved from the install store", async () => {
    vi.mocked(WebClient).mockClear()
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "1234.56" })

    const { store } = createFakeInstallationStore()
    await store.saveInstall({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-stored-token",
      botUserId: "U-BOT",
      scopes: ["chat:write"],
    })

    const token = await getSlackTokenForWorkspace(WorkspaceId("T-WORKSPACE"), store)
    expect(token).toBe("xoxb-stored-token")

    const result = await postMessage({
      channelId: "C-123",
      text: "Reply",
      token: token ?? undefined,
    })

    expect(result).toEqual({ ok: true, messageId: "1234.56" })
    expect(vi.mocked(WebClient)).toHaveBeenCalledWith("xoxb-stored-token")
  })

  it("derives the notification fallback text from blocks when no text is given", async () => {
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "1234.56" })

    await postMessage({
      channelId: "C-123",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "New request" } },
        { type: "section", text: { type: "mrkdwn", text: "*what:* landing page" } },
        { type: "actions", elements: [] },
      ],
      token: "xoxb-stored-token",
    })

    expect(mockChatPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: "New request\n*what:* landing page" }),
    )
  })
})

describe("appendFeedbackButtonsToBlocks", () => {
  it("appends positive and negative feedback buttons without mutating existing blocks", () => {
    const originalBlocks = [
      { type: "section", text: { type: "mrkdwn", text: "Agency reply" } },
    ] as const

    const blocks = appendFeedbackButtonsToBlocks([...originalBlocks])

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual(originalBlocks[0])
    expect(blocks[1]).toEqual({
      type: "context_actions",
      elements: [
        {
          type: "feedback_buttons",
          action_id: "feedback_buttons",
          positive_button: {
            text: { type: "plain_text", text: "Good response" },
            accessibility_label: "Mark this reply as helpful",
            value: "positive",
          },
          negative_button: {
            text: { type: "plain_text", text: "Bad response" },
            accessibility_label: "Mark this reply as unhelpful",
            value: "negative",
          },
        },
      ],
    })
    expect(originalBlocks).toHaveLength(1)
  })
})

describe("streamDirectMessageReply", () => {
  async function* replyChunks(): AsyncIterable<string> {
    yield "**Hello**"
    yield " there"
    yield " — ready"
  }

  it("streams markdown chunks in order", async () => {
    mockChatStartStream.mockResolvedValue({ ok: true, ts: "1234.56" })
    mockChatAppendStream.mockResolvedValue({ ok: true })
    mockChatStopStream.mockResolvedValue({ ok: true, ts: "1234.56" })

    const result = await streamDirectMessageReply({
      channelId: "D-123",
      threadTs: "1111.22",
      chunks: replyChunks(),
      token: "xoxb-stored-token",
    })

    expect(result).toEqual({ ok: true, messageId: "1234.56" })
    expect(mockChatStartStream).toHaveBeenCalledWith({
      channel: "D-123",
      thread_ts: "1111.22",
      markdown_text: "**Hello**",
    })
    expect(mockChatAppendStream).toHaveBeenCalledWith({
      channel: "D-123",
      ts: "1234.56",
      markdown_text: " there",
    })
    expect(mockChatAppendStream).toHaveBeenCalledWith({
      channel: "D-123",
      ts: "1234.56",
      markdown_text: " — ready",
    })
    expect(mockChatStopStream).toHaveBeenCalledWith({ channel: "D-123", ts: "1234.56" })
    expect(mockChatUpdate).toHaveBeenCalledWith({
      channel: "D-123",
      ts: "1234.56",
      text: "*Hello* there — ready",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "*Hello* there — ready" } },
      ]),
    })
    expect(mockChatPostMessage).not.toHaveBeenCalled()
  })

  it("falls back to postMessage when streaming fails", async () => {
    mockChatStartStream.mockResolvedValue({ ok: true, ts: "1234.56" })
    mockChatAppendStream.mockRejectedValue(new Error("stream unavailable"))
    mockChatPostMessage.mockResolvedValue({ ok: true, ts: "9999.00" })

    const result = await streamDirectMessageReply({
      channelId: "D-123",
      chunks: replyChunks(),
      token: "xoxb-stored-token",
    })

    expect(result).toEqual({ ok: true, messageId: "9999.00" })
    expect(mockChatPostMessage).toHaveBeenCalledWith({
      channel: "D-123",
      text: "*Hello* there — ready",
      blocks: appendFeedbackButtonsToBlocks([
        { type: "section", text: { type: "mrkdwn", text: "*Hello* there — ready" } },
      ]),
    })
  })
})

describe("setAssistantStatus", () => {
  it("sets the assistant loading status on the thread with the given token", async () => {
    mockAssistantSetStatus.mockResolvedValue({ ok: true })

    await setAssistantStatus({
      channelId: "C-123",
      threadTs: "1234567890.0001",
      status: "is thinking…",
      token: "xoxb-stored-token",
    })

    expect(mockAssistantSetStatus).toHaveBeenCalledWith({
      channel_id: "C-123",
      thread_ts: "1234567890.0001",
      status: "is thinking…",
    })
  })

  it("throws SlackMessengerError when Slack responds not ok", async () => {
    mockAssistantSetStatus.mockResolvedValue({ ok: false, error: "not_allowed" })

    await expect(
      setAssistantStatus({ channelId: "C-123", threadTs: "123.45", status: "is thinking…" }),
    ).rejects.toBeInstanceOf(SlackMessengerError)
  })
})

describe("setAssistantSuggestedPrompts", () => {
  it("sets assistant suggested prompts through Slack's assistant API", async () => {
    mockApiCall.mockResolvedValue({ ok: true })

    await setAssistantSuggestedPrompts({
      channelId: "D-AGENCY",
      prompts: [{ title: "Start a brief", message: "We need help with a launch brief" }],
      token: "xoxb-stored-token",
    })

    expect(mockApiCall).toHaveBeenCalledWith("assistant.threads.setSuggestedPrompts", {
      channel_id: "D-AGENCY",
      prompts: [{ title: "Start a brief", message: "We need help with a launch brief" }],
    })
  })

  it("throws SlackMessengerError when Slack rejects suggested prompts", async () => {
    mockApiCall.mockResolvedValue({ ok: false, error: "missing_scope" })

    await expect(
      setAssistantSuggestedPrompts({
        channelId: "D-AGENCY",
        prompts: [{ title: "Start", message: "Start" }],
      }),
    ).rejects.toBeInstanceOf(SlackMessengerError)
  })
})
