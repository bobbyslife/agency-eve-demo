import { beforeEach, describe, expect, it, vi } from "vitest"
import { handleDirectMessage } from "../../../src/handlers/direct-message"
import { ClientId, WorkspaceId } from "../../../src/shared/types"

const resolveClientWorkspace = vi.fn()
const getOnboardingStatus = vi.fn()
const retrieveMemory = vi.fn()
const runOnboardingConversation = vi.fn()
const markOnboardingCompleted = vi.fn()
const sendDirectMessage = vi.fn()

function makeEvent(text: string) {
  return {
    kind: "slack.direct_message" as const,
    workspaceId: WorkspaceId("T-CLIENT"),
    channelId: "D-123",
    channelType: "im" as const,
    threadId: "D-123",
    messageId: "1234567890.0001",
    userId: "U-123",
    text,
    timestamp: "1234567890.0001",
  }
}

function makeDeps() {
  return {
    resolveClientWorkspace,
    getOnboardingStatus,
    retrieveMemory,
    runOnboardingConversation,
    markOnboardingCompleted,
    sendDirectMessage,
  }
}

describe("handleDirectMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveClientWorkspace.mockResolvedValue({
      workspaceId: WorkspaceId("W-123"),
      clientId: ClientId("client-uuid"),
    })
    getOnboardingStatus.mockResolvedValue(false)
    retrieveMemory.mockResolvedValue([
      {
        memoryId: "mem-1" as never,
        content: "Client prefers Webflow.",
        source: "onboarding",
        relevanceScore: 0.9,
      },
    ])
    runOnboardingConversation.mockResolvedValue({
      reply: "Got it.",
      completed: false,
    })
    markOnboardingCompleted.mockResolvedValue(undefined)
    sendDirectMessage.mockResolvedValue({ ok: true, messageId: "1234.56" })
  })

  it("resolves the client workspace, retrieves memory, runs onboarding, and sends the reply", async () => {
    const event = makeEvent("We make workflow automation software.")

    await handleDirectMessage(event, makeDeps())

    expect(resolveClientWorkspace).toHaveBeenCalledWith(WorkspaceId("T-CLIENT"))
    expect(getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-uuid"))
    expect(retrieveMemory).toHaveBeenCalledWith(ClientId("client-uuid"), event.text, 5)
    expect(runOnboardingConversation).toHaveBeenCalledWith({
      clientId: ClientId("client-uuid"),
      message: event.text,
      memorySnippets: [
        {
          memoryId: "mem-1",
          content: "Client prefers Webflow.",
          source: "onboarding",
          relevanceScore: 0.9,
        },
      ],
      isFirstMessage: false,
      onboardingCompleted: false,
    })
    expect(sendDirectMessage).toHaveBeenCalledWith(event, "Got it.")
    expect(markOnboardingCompleted).not.toHaveBeenCalled()
  })

  it("passes an empty memory list when no memory is found", async () => {
    retrieveMemory.mockResolvedValue([])
    const event = makeEvent("hello")

    await handleDirectMessage(event, makeDeps())

    expect(runOnboardingConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        memorySnippets: [],
      }),
    )
  })

  it("passes onboardingCompleted true when the client is already onboarded", async () => {
    getOnboardingStatus.mockResolvedValue(true)
    const event = makeEvent("hello again")

    await handleDirectMessage(event, makeDeps())

    expect(runOnboardingConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        onboardingCompleted: true,
      }),
    )
    expect(markOnboardingCompleted).not.toHaveBeenCalled()
  })

  it("marks onboarding completed when the subagent returns completed true", async () => {
    runOnboardingConversation.mockResolvedValue({
      reply: "You're all set.",
      completed: true,
    })
    const event = makeEvent("thanks")

    await handleDirectMessage(event, makeDeps())

    expect(markOnboardingCompleted).toHaveBeenCalledWith(ClientId("client-uuid"))
    expect(sendDirectMessage).toHaveBeenCalledWith(event, "You're all set.")
  })

  it("does not mark onboarding completed when already onboarded", async () => {
    getOnboardingStatus.mockResolvedValue(true)
    runOnboardingConversation.mockResolvedValue({
      reply: "Welcome back.",
      completed: true,
    })
    const event = makeEvent("hello")

    await handleDirectMessage(event, makeDeps())

    expect(markOnboardingCompleted).not.toHaveBeenCalled()
  })
})
