import { describe, expect, it, vi } from "vitest"
import { handleThreadReply, type ThreadReplyDependencies } from "../../../src/handlers/thread-reply"
import {
  ClientId,
  type Request,
  RequestId,
  type SlackDomainEvent,
  WorkspaceId,
} from "../../../src/shared/types"

function makeEvent(overrides: Partial<SlackDomainEvent> = {}): SlackDomainEvent {
  return {
    kind: "slack.thread.reply",
    workspaceId: WorkspaceId("T-123"),
    channelId: "C-123",
    threadId: "1234567890.0001",
    messageId: "1234567890.0005",
    userId: "U-123",
    text: "Yes, confirm",
    timestamp: "1234567890.0005",
    ...overrides,
  }
}

function makeRequest(overrides: Partial<Request> = {}): Request {
  return {
    id: RequestId("req-123"),
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "1234567890.0001",
    status: "Clarifying",
    context: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<ThreadReplyDependencies> = {}): ThreadReplyDependencies {
  return {
    getRequestByThread: vi.fn().mockResolvedValue(makeRequest()),
    resolveClientWorkspace: vi.fn().mockResolvedValue({
      workspaceId: WorkspaceId("W-123"),
      clientId: ClientId("client-1"),
    }),
    getOnboardingStatus: vi.fn().mockResolvedValue(true),
    retrieveMemory: vi.fn().mockResolvedValue([]),
    runOnboardingConversation: vi.fn().mockResolvedValue({
      reply: "Welcome!",
      completed: false,
    }),
    markOnboardingCompleted: vi.fn().mockResolvedValue(undefined),
    sendThreadReply: vi.fn().mockResolvedValue(undefined),
    runIntake: vi.fn().mockResolvedValue({ status: "Clarifying" }),
    routeClientFollowUp: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("handleThreadReply", () => {
  it("resolves the request and hands off to runIntake when onboarded", async () => {
    const event = makeEvent()
    const deps = makeDeps()

    await handleThreadReply(event, deps)

    expect(deps.getRequestByThread).toHaveBeenCalledWith(
      event.workspaceId,
      event.channelId,
      event.threadId,
    )
    expect(deps.getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-1"))
    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event,
        clientId: ClientId("client-1"),
      }),
    )
    expect(deps.runOnboardingConversation).not.toHaveBeenCalled()
  })

  it("throws when no active Request matches the thread", async () => {
    const event = makeEvent()
    const deps: ThreadReplyDependencies = {
      ...makeDeps(),
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
    }

    await expect(handleThreadReply(event, deps)).rejects.toThrow("No Request found for this thread")
  })

  it("routes SentToClient replies to the Client Response Agent", async () => {
    const event = makeEvent()
    const deps: ThreadReplyDependencies = {
      ...makeDeps(),
      getRequestByThread: vi.fn().mockResolvedValue(makeRequest({ status: "SentToClient" })),
    }

    await handleThreadReply(event, deps)

    expect(deps.routeClientFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        event,
        request: expect.objectContaining({ status: "SentToClient" }),
        clientId: ClientId("client-1"),
      }),
    )
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.runOnboardingConversation).not.toHaveBeenCalled()
  })

  it("routes NeedsClientInfo replies back to Intake Agent when onboarded", async () => {
    const event = makeEvent()
    const deps: ThreadReplyDependencies = {
      ...makeDeps(),
      getRequestByThread: vi.fn().mockResolvedValue(makeRequest({ status: "NeedsClientInfo" })),
    }

    await handleThreadReply(event, deps)

    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event,
        request: expect.objectContaining({ status: "NeedsClientInfo" }),
        clientId: ClientId("client-1"),
      }),
    )
    expect(deps.routeClientFollowUp).not.toHaveBeenCalled()
    expect(deps.runOnboardingConversation).not.toHaveBeenCalled()
  })

  it("routes un-onboarded intake-status replies to onboarding instead of intake", async () => {
    const event = makeEvent({ text: "We build analytics tools." })
    const deps: ThreadReplyDependencies = {
      ...makeDeps({
        getOnboardingStatus: vi.fn().mockResolvedValue(false),
        retrieveMemory: vi.fn().mockResolvedValue([
          {
            memoryId: "mem-1" as never,
            content: "Client works in SaaS.",
            source: "onboarding",
            relevanceScore: 0.7,
          },
        ]),
        runOnboardingConversation: vi.fn().mockResolvedValue({
          reply: "Got it — what is your website URL?",
          completed: false,
        }),
      }),
    }

    await handleThreadReply(event, deps)

    expect(deps.getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-1"))
    expect(deps.retrieveMemory).toHaveBeenCalledWith(ClientId("client-1"), event.text, 5)
    expect(deps.runOnboardingConversation).toHaveBeenCalledWith({
      clientId: ClientId("client-1"),
      message: event.text,
      memorySnippets: [
        {
          memoryId: "mem-1",
          content: "Client works in SaaS.",
          source: "onboarding",
          relevanceScore: 0.7,
        },
      ],
      isFirstMessage: false,
      onboardingCompleted: false,
    })
    expect(deps.sendThreadReply).toHaveBeenCalledWith(event, "Got it — what is your website URL?")
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.routeClientFollowUp).not.toHaveBeenCalled()
    expect(deps.markOnboardingCompleted).not.toHaveBeenCalled()
  })

  it("marks onboarding completed when un-onboarded thread reply completes onboarding", async () => {
    const event = makeEvent({ text: "acme.com" })
    const deps: ThreadReplyDependencies = {
      ...makeDeps({
        getOnboardingStatus: vi.fn().mockResolvedValue(false),
        runOnboardingConversation: vi.fn().mockResolvedValue({
          reply: "You're all set.",
          completed: true,
        }),
      }),
    }

    await handleThreadReply(event, deps)

    expect(deps.markOnboardingCompleted).toHaveBeenCalledWith(ClientId("client-1"))
    expect(deps.sendThreadReply).toHaveBeenCalledWith(event, "You're all set.")
    expect(deps.runIntake).not.toHaveBeenCalled()
  })
})
