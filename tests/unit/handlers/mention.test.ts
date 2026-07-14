import { describe, expect, it, vi } from "vitest"
import * as schema from "../../../src/db/schema"
import { handleMention, type MentionDependencies } from "../../../src/handlers/mention"
import { ClientId, RequestId, type SlackDomainEvent, WorkspaceId } from "../../../src/shared/types"

const { getDbMock } = vi.hoisted(() => ({
  getDbMock: vi.fn(),
}))

vi.mock("../../../src/db/client", () => ({
  getDb: getDbMock,
}))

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

function makeDeps(overrides: Partial<MentionDependencies> = {}): MentionDependencies {
  return {
    resolveClientWorkspace: vi.fn().mockResolvedValue({
      workspaceId: WorkspaceId("ws-uuid"),
      clientId: ClientId("client-uuid"),
    }),
    getOnboardingStatus: vi.fn().mockResolvedValue(true),
    retrieveMemory: vi.fn().mockResolvedValue([]),
    runOnboardingConversation: vi.fn().mockResolvedValue({
      reply: "Welcome!",
      completed: false,
    }),
    markOnboardingCompleted: vi.fn().mockResolvedValue(undefined),
    sendThreadReply: vi.fn().mockResolvedValue({ ok: true as const, messageId: "1234.56" }),
    createRequest: vi.fn().mockResolvedValue(RequestId("request-uuid")),
    runIntake: vi.fn().mockResolvedValue({ status: "Clarifying" }),
    ...overrides,
  }
}

function makeWorkspaceDb(returnedRows: Array<{ id: string; clientId: string }>) {
  const returning = vi.fn(() => Promise.resolve(returnedRows))
  const onConflictDoUpdate = vi.fn(() => ({ returning }))
  const values = vi.fn(() => ({ onConflictDoUpdate, returning }))

  return {
    insert: vi.fn(() => ({ values })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: vi.fn(() => Promise.resolve([])) })),
      })),
    })),
    values,
    onConflictDoUpdate,
    returning,
  }
}

describe("handleMention", () => {
  it("upserts the Client Workspace and returns the existing client on conflict", async () => {
    const fakeDb = makeWorkspaceDb([{ id: "ws-existing", clientId: "client-existing" }])
    getDbMock.mockReturnValue(fakeDb as never)

    const { resolveClientWorkspace } = await import("../../../src/handlers/mention")

    const resolved = await resolveClientWorkspace(WorkspaceId("T-123"), "Acme")

    expect(fakeDb.insert).toHaveBeenCalledWith(schema.clients)
    expect(fakeDb.insert).toHaveBeenCalledWith(schema.clientWorkspaces)
    expect(fakeDb.onConflictDoUpdate).toHaveBeenCalledWith({
      target: schema.clientWorkspaces.slackWorkspaceId,
      set: {
        slackTeamName: "Acme",
      },
    })
    expect(resolved.clientId).toBe(ClientId("client-existing"))
    expect(resolved.workspaceId).toBe(WorkspaceId("ws-existing"))
  })

  it("resolves workspace, creates a Request, and replies in thread when onboarded", async () => {
    const event = makeEvent()
    const deps = makeDeps()

    await handleMention(event, deps)

    expect(deps.resolveClientWorkspace).toHaveBeenCalledWith(event.workspaceId)
    expect(deps.getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-uuid"))
    expect(deps.createRequest).toHaveBeenCalledWith({
      workspaceId: WorkspaceId("ws-uuid"),
      channelId: "C-123",
      threadId: "1234567890.0001",
      userId: "U-123",
      text: "hello Agency",
    })
    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event,
        clientId: ClientId("client-uuid"),
      }),
    )
    expect(deps.sendThreadReply).not.toHaveBeenCalled()
    expect(deps.runOnboardingConversation).not.toHaveBeenCalled()
  })

  it("replies in the same thread when mentioned inside a thread", async () => {
    const event = makeEvent({
      threadId: "1234567890.0000",
      messageId: "1234567890.0005",
    })
    const deps = makeDeps()

    await handleMention(event, deps)

    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ threadId: "1234567890.0000" }),
        clientId: ClientId("client-uuid"),
      }),
    )
  })

  it("bubbles up runIntake failures", async () => {
    const event = makeEvent()
    const deps: MentionDependencies = {
      ...makeDeps(),
      runIntake: vi.fn().mockRejectedValue(new Error("Intake failed")),
    }

    await expect(handleMention(event, deps)).rejects.toThrow("Intake failed")
  })

  it("runs onboarding conversation in thread and does not create Request when not onboarded", async () => {
    const event = makeEvent()
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      retrieveMemory: vi.fn().mockResolvedValue([
        {
          memoryId: "mem-1" as never,
          content: "Client is a design studio.",
          source: "onboarding",
          relevanceScore: 0.8,
        },
      ]),
      runOnboardingConversation: vi.fn().mockResolvedValue({
        reply: "Thanks — what is your website URL?",
        completed: false,
      }),
    })

    await handleMention(event, deps)

    expect(deps.getOnboardingStatus).toHaveBeenCalledWith(ClientId("client-uuid"))
    expect(deps.retrieveMemory).toHaveBeenCalledWith(ClientId("client-uuid"), event.text, 5)
    expect(deps.runOnboardingConversation).toHaveBeenCalledWith({
      clientId: ClientId("client-uuid"),
      message: event.text,
      memorySnippets: [
        {
          memoryId: "mem-1",
          content: "Client is a design studio.",
          source: "onboarding",
          relevanceScore: 0.8,
        },
      ],
      isFirstMessage: true,
      onboardingCompleted: false,
    })
    expect(deps.sendThreadReply).toHaveBeenCalledWith(event, "Thanks — what is your website URL?")
    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.markOnboardingCompleted).not.toHaveBeenCalled()
  })

  it("marks onboarding completed and sends handoff when onboarding conversation completes", async () => {
    const event = makeEvent()
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      runOnboardingConversation: vi.fn().mockResolvedValue({
        reply: "You're all set — @mention me when you have a request.",
        completed: true,
      }),
    })

    await handleMention(event, deps)

    expect(deps.markOnboardingCompleted).toHaveBeenCalledWith(ClientId("client-uuid"))
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      event,
      "You're all set — @mention me when you have a request.",
    )
    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
  })
})
