import type { WebClient } from "@slack/web-api"
import { describe, expect, it, vi } from "vitest"
import { buildIntakeContext } from "../../../src/intake/context"
import {
  ClientId,
  type MemorySnippet,
  type SlackDomainEvent,
  WorkspaceId,
} from "../../../src/shared/types"

function makeEvent(overrides: Partial<SlackDomainEvent> = {}): SlackDomainEvent {
  return {
    kind: "slack.mention",
    workspaceId: WorkspaceId("T-123"),
    channelId: "C-123",
    threadId: "1234567890.0001",
    messageId: "1234567890.0001",
    userId: "U-123",
    text: "hello Agency",
    timestamp: "1234567890.0001",
    ...overrides,
  }
}

function makeSlackClient(
  threadMessages: unknown[] = [],
  channelMessages: unknown[] = [],
): WebClient {
  return {
    conversations: {
      replies: vi.fn().mockResolvedValue({ ok: true, messages: threadMessages }),
      history: vi.fn().mockResolvedValue({ ok: true, messages: channelMessages }),
    },
  } as unknown as WebClient
}

function makeRetrieveMemory(values: readonly MemorySnippet[] = []) {
  return vi.fn().mockResolvedValue(values)
}

describe("buildIntakeContext", () => {
  it("normalises thread and channel messages", async () => {
    const event = makeEvent()
    const client = makeSlackClient(
      [
        { user: "U-123", text: "hello Agency", ts: "1", bot_id: "" },
        { bot_id: "B-1", text: "Hi there", ts: "2" },
      ],
      [{ user: "U-456", text: "Earlier message", ts: "0" }],
    )

    const context = await buildIntakeContext({
      event,
      clientId: ClientId("client-1"),
      slackClient: client,
      retrieveMemory: makeRetrieveMemory(),
    })

    expect(context.threadMessages).toHaveLength(2)
    expect(context.threadMessages[0]).toMatchObject({
      userId: "U-123",
      text: "hello Agency",
      timestamp: "1",
      isBot: false,
    })
    expect(context.threadMessages[1]).toMatchObject({
      userId: "B-1",
      text: "Hi there",
      timestamp: "2",
      isBot: true,
    })

    expect(context.recentChannelMessages).toHaveLength(1)
    expect(context.recentChannelMessages[0]?.text).toBe("Earlier message")
  })

  it("includes relevant Client Memory snippets", async () => {
    const event = makeEvent({ text: "landing page" })
    const snippets: MemorySnippet[] = [
      {
        memoryId: "mem-1" as never,
        content: "Client prefers Webflow",
        source: "onboarding",
        relevanceScore: 0.9,
      },
    ]

    const context = await buildIntakeContext({
      event,
      clientId: ClientId("client-1"),
      slackClient: makeSlackClient(),
      retrieveMemory: makeRetrieveMemory(snippets),
    })

    expect(context.memorySnippets).toHaveLength(1)
    expect(context.memorySnippets[0]?.content).toBe("Client prefers Webflow")
  })

  it("filters out malformed Slack messages", async () => {
    const event = makeEvent()
    const client = makeSlackClient([
      { text: "missing user and ts" },
      { user: "U-123", text: "valid", ts: "1" },
      "not an object",
    ])

    const context = await buildIntakeContext({
      event,
      clientId: ClientId("client-1"),
      slackClient: client,
      retrieveMemory: makeRetrieveMemory(),
    })

    expect(context.threadMessages).toHaveLength(1)
    expect(context.threadMessages[0]?.text).toBe("valid")
  })

  it("surfaces Slack API failures", async () => {
    const event = makeEvent()
    const client = {
      conversations: {
        replies: vi.fn().mockResolvedValue({ ok: false, error: "channel_not_found" }),
        history: vi.fn().mockResolvedValue({ ok: true, messages: [] }),
      },
    } as unknown as WebClient

    await expect(
      buildIntakeContext({
        event,
        clientId: ClientId("client-1"),
        slackClient: client,
        retrieveMemory: makeRetrieveMemory(),
      }),
    ).rejects.toThrow("conversations.replies failed")
  })
})
