import type { Client, ClientSession, MessageResponse } from "eve/client"
import { describe, expect, it, vi } from "vitest"
import {
  createEveClient,
  EveSubagentError,
  resolveEveHost,
} from "../../../../src/agents/eve/client"
import { ClientId, MemoryId, WorkspaceId } from "../../../../src/shared/types"

function makeFakeClient(responseData: unknown): Client {
  const fakeResponse: MessageResponse<unknown> = {
    result: vi.fn().mockResolvedValue({
      status: "completed",
      data: responseData,
      sessionId: "ses-test",
    }),
  } as unknown as MessageResponse<unknown>

  const fakeSession: ClientSession = {
    send: vi.fn().mockResolvedValue(fakeResponse),
  } as unknown as ClientSession

  return {
    session: vi.fn().mockReturnValue(fakeSession),
  } as unknown as Client
}

function makeFakeClientWithResponses(responses: Record<string, unknown>): Client {
  const fakeSession: ClientSession = {
    send: vi.fn().mockImplementation(async (call) => {
      const message = JSON.parse(call.message as string)
      const responseData = responses[message.command] ?? {}
      return {
        result: vi.fn().mockResolvedValue({
          status: "completed",
          data: responseData,
          sessionId: "ses-test",
        }),
      }
    }),
  } as unknown as ClientSession

  return {
    session: vi.fn().mockReturnValue(fakeSession),
  } as unknown as Client
}

function getSentMessage(client: Client): unknown {
  const session = client.session()
  const call = (session.send as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]
  if (!call?.message) {
    return undefined
  }
  return JSON.parse(call.message as string)
}

function makeFailedClient(): Client {
  const fakeResponse: MessageResponse<unknown> = {
    result: vi.fn().mockResolvedValue({
      status: "failed",
      sessionId: "ses-failed",
    }),
  } as unknown as MessageResponse<unknown>

  const fakeSession: ClientSession = {
    send: vi.fn().mockResolvedValue(fakeResponse),
  } as unknown as ClientSession

  return {
    session: vi.fn().mockReturnValue(fakeSession),
  } as unknown as Client
}

describe("createEveClient", () => {
  it("invokeResearchTopic parses findings and sends topic + query only", async () => {
    const client = makeFakeClient({
      findings: [
        {
          finding: "Three main competitors.",
          url: "https://example.com",
          source: "Example",
        },
      ],
    })

    const eve = createEveClient({ client })
    const findings = await eve.invokeResearchTopic("Competitors", "main competitors")

    expect(findings).toHaveLength(1)
    expect(findings[0]).toEqual({
      finding: "Three main competitors.",
      url: "https://example.com",
      source: "Example",
    })

    const sent = getSentMessage(client)
    expect(sent).toEqual({
      command: "research_topic",
      topic: "Competitors",
      query: "main competitors",
    })
  })

  it("invokeMemoryRetrieve parses snippets", async () => {
    const client = makeFakeClient({
      operation: "retrieve",
      snippets: [
        {
          memoryId: "mem-1",
          content: "Prefers Webflow.",
          source: "onboarding",
          relevanceScore: 0.9,
        },
      ],
    })

    const eve = createEveClient({ client })
    const snippets = await eve.invokeMemoryRetrieve(ClientId("client-1"), "platform", 3)

    expect(snippets).toHaveLength(1)
    expect(snippets[0]).toEqual({
      memoryId: MemoryId("mem-1"),
      content: "Prefers Webflow.",
      source: "onboarding",
      relevanceScore: 0.9,
    })

    const sent = getSentMessage(client)
    expect(sent).toMatchObject({
      command: "retrieve_memory",
      operation: "retrieve",
      clientId: "client-1",
      query: "platform",
      limit: 3,
    })
  })

  it("invokeMemoryRecord parses a memory id", async () => {
    const client = makeFakeClient({
      operation: "record",
      memoryId: "mem-2",
    })

    const eve = createEveClient({ client })
    const memoryId = await eve.invokeMemoryRecord({
      clientId: ClientId("client-1"),
      content: "Budget is $50k.",
      source: "conversation.confirmed",
    })

    expect(memoryId).toBe(MemoryId("mem-2"))

    const sent = getSentMessage(client)
    expect(sent).toMatchObject({
      command: "record_memory",
      operation: "record",
      clientId: "client-1",
      content: "Budget is $50k.",
      source: "conversation.confirmed",
    })
  })

  it("invokeMemoryOnboard parses onboarding result", async () => {
    const client = makeFakeClient({
      operation: "onboard",
      clientId: "client-1",
      workspaceId: "workspace-1",
      memoryIds: ["mem-3"],
    })

    const eve = createEveClient({ client })
    const result = await eve.invokeMemoryOnboard({
      slackWorkspaceId: "T-123",
      slackTeamName: "Acme",
      installedByUserId: "U-123",
    })

    expect(result).toEqual({
      clientId: ClientId("client-1"),
      workspaceId: WorkspaceId("workspace-1"),
      memoryIds: [MemoryId("mem-3")],
    })

    const sent = getSentMessage(client)
    expect(sent).toMatchObject({
      command: "onboard_client",
      operation: "onboard",
      slackWorkspaceId: "T-123",
      slackTeamName: "Acme",
      installedByUserId: "U-123",
    })
  })

  it("invokeOnboardingConversation parses reply, completed flag, and records memory", async () => {
    const client = makeFakeClientWithResponses({
      run_onboarding_conversation: {
        reply: "Got it.",
        completed: false,
        memoryRecords: [{ content: "Client makes workflow automation software." }],
      },
      record_memory: {
        operation: "record",
        memoryId: "mem-onboarding-1",
      },
    })

    const eve = createEveClient({ client })
    const result = await eve.invokeOnboardingConversation({
      clientId: ClientId("client-1"),
      message: "We make workflow automation software.",
      memorySnippets: [],
      isFirstMessage: false,
      onboardingCompleted: false,
    })

    expect(result).toEqual({
      reply: "Got it.",
      completed: false,
      memoryRecords: [
        {
          content: "Client makes workflow automation software.",
          source: "client.onboarding.answer",
        },
      ],
    })

    const sent = getSentMessage(client)
    expect(sent).toMatchObject({
      command: "run_onboarding_conversation",
      clientId: "client-1",
      message: "We make workflow automation software.",
      isFirstMessage: false,
      onboardingCompleted: false,
    })
  })

  it("throws EveSubagentError when Eve session fails", async () => {
    const eve = createEveClient({ client: makeFailedClient() })

    await expect(eve.invokeResearchTopic("Competitors", "main competitors")).rejects.toBeInstanceOf(
      EveSubagentError,
    )
  })

  it("throws EveSubagentError when memory operation mismatches", async () => {
    const client = makeFakeClient({
      operation: "record",
      memoryId: "mem-2",
    })

    const eve = createEveClient({ client })

    await expect(eve.invokeMemoryRetrieve(ClientId("client-1"), "platform")).rejects.toBeInstanceOf(
      EveSubagentError,
    )
  })
})

describe("resolveEveHost", () => {
  it("prefers EVE_HOST when set", () => {
    expect(
      resolveEveHost({
        EVE_HOST: "https://explicit.example.com",
        VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app",
        VERCEL_URL: "preview.vercel.app",
      }),
    ).toBe("https://explicit.example.com")
  })

  it("falls back to VERCEL_PROJECT_PRODUCTION_URL", () => {
    expect(
      resolveEveHost({
        VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app",
        VERCEL_URL: "preview.vercel.app",
      }),
    ).toBe("https://prod.vercel.app")
  })

  it("falls back to VERCEL_URL", () => {
    expect(
      resolveEveHost({
        VERCEL_URL: "preview.vercel.app",
      }),
    ).toBe("https://preview.vercel.app")
  })

  it("falls back to VERCEL_PROJECT_PRODUCTION_URL", () => {
    expect(
      resolveEveHost({
        VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app",
        VERCEL_URL: "preview.vercel.app",
      }),
    ).toBe("https://prod.vercel.app")
  })

  it("falls back to VERCEL_URL", () => {
    expect(
      resolveEveHost({
        VERCEL_URL: "preview.vercel.app",
      }),
    ).toBe("https://preview.vercel.app")
  })

  it("defaults to localhost in development", () => {
    expect(resolveEveHost({})).toBe("http://localhost:3000")
  })
})
