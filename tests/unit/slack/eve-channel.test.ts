import { describe, expect, it, vi } from "vitest"
import { ClientId, type Request, RequestId, WorkspaceId } from "../../../src/shared/types"
import {
  type ChannelIntakeDependencies,
  type ChannelIntakeInput,
  resolveThreadMessages,
  runChannelIntake,
} from "../../../src/slack/eve-channel"

function makeInput(overrides: Partial<ChannelIntakeInput> = {}): ChannelIntakeInput {
  return {
    kind: "slack.thread.reply",
    surface: "channel",
    slackTeamId: "T-CLIENT",
    slackChannelId: "C-REQUESTS",
    threadTs: "1710000000.000100",
    messageTs: "1710000000.000200",
    userId: "U-CLIENT",
    text: "We can confirm the scope.",
    timestamp: "1710000000.000200",
    threadMessages: [],
    reply: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function makeRequest(overrides: Partial<Request> = {}): Request {
  return {
    id: RequestId("req-1"),
    workspaceId: WorkspaceId("W-CLIENT"),
    channelId: "C-REQUESTS",
    threadId: "1710000000.000100",
    status: "Clarifying",
    context: {},
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<ChannelIntakeDependencies> = {}): ChannelIntakeDependencies {
  return {
    resolveClientWorkspace: vi.fn().mockResolvedValue({
      workspaceId: WorkspaceId("W-CLIENT"),
      clientId: ClientId("client-1"),
    }),
    getRequestByThread: vi.fn().mockResolvedValue(makeRequest()),
    createRequest: vi.fn().mockResolvedValue(RequestId("req-created")),
    getRequestById: vi.fn().mockResolvedValue(makeRequest({ id: RequestId("req-created") })),
    runIntake: vi.fn().mockResolvedValue({ status: "Clarifying" }),
    routeClientFollowUp: vi.fn().mockResolvedValue(undefined),
    getOnboardingStatus: vi.fn().mockResolvedValue(true),
    retrieveMemory: vi.fn().mockResolvedValue([]),
    runOnboardingConversation: vi
      .fn()
      .mockResolvedValue({ reply: "Welcome — what does your company do?", completed: false }),
    markOnboardingCompleted: vi.fn().mockResolvedValue(undefined),
    withThreadLock: vi.fn((_key, turn) => turn()),
    ...overrides,
  }
}

describe("runChannelIntake", () => {
  it("creates a Request when an app mention starts a new channel thread", async () => {
    const input = makeInput({ kind: "slack.mention", text: "<@U-BOT> Build us a website" })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
    })

    await runChannelIntake(input, deps)

    expect(deps.createRequest).toHaveBeenCalledWith({
      workspaceId: WorkspaceId("W-CLIENT"),
      channelId: "C-REQUESTS",
      threadId: "1710000000.000100",
      userId: "U-CLIENT",
      text: "<@U-BOT> Build us a website",
    })
    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ kind: "slack.mention" }),
        clientId: ClientId("client-1"),
      }),
      input,
    )
  })

  it("continues an existing Request for an untagged channel thread reply", async () => {
    const input = makeInput({ kind: "slack.thread.reply" })
    const request = makeRequest({ status: "NeedsClientInfo" })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockResolvedValue(request),
    })

    await runChannelIntake(input, deps)

    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).toHaveBeenCalledWith(
      {
        event: {
          kind: "slack.thread.reply",
          workspaceId: WorkspaceId("W-CLIENT"),
          channelId: "C-REQUESTS",
          channelType: "channel",
          threadId: "1710000000.000100",
          messageId: "1710000000.000200",
          userId: "U-CLIENT",
          text: "We can confirm the scope.",
          timestamp: "1710000000.000200",
        },
        request,
        clientId: ClientId("client-1"),
        slackTeamId: "T-CLIENT",
      },
      input,
    )
  })

  it("ignores an untagged channel thread reply when no Request exists", async () => {
    const input = makeInput({ kind: "slack.thread.reply" })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
    })

    await runChannelIntake(input, deps)

    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.routeClientFollowUp).not.toHaveBeenCalled()
  })

  it("routes SentToClient thread replies to the Client Response Agent", async () => {
    const input = makeInput({ kind: "slack.thread.reply" })
    const request = makeRequest({ status: "SentToClient" })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockResolvedValue(request),
    })

    await runChannelIntake(input, deps)

    expect(deps.routeClientFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ kind: "slack.thread.reply" }),
        request,
        clientId: ClientId("client-1"),
      }),
      input,
    )
    expect(deps.runIntake).not.toHaveBeenCalled()
  })

  it("runs onboarding inline in a DM when the company has not onboarded", async () => {
    const input = makeInput({
      kind: "slack.direct_message",
      surface: "im",
      text: "hey",
    })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      runOnboardingConversation: vi
        .fn()
        .mockResolvedValue({ reply: "Welcome! What does your company do?", completed: false }),
    })

    await runChannelIntake(input, deps)

    expect(deps.runOnboardingConversation).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: ClientId("client-1"), isFirstMessage: false }),
    )
    expect(input.reply).toHaveBeenCalledWith("Welcome! What does your company do?")
    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
  })

  it("runs channel-mention onboarding in the thread where the bot was mentioned", async () => {
    const input = makeInput({
      kind: "slack.mention",
      surface: "channel",
      text: "<@U-BOT> build us a site",
    })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
      runOnboardingConversation: vi
        .fn()
        .mockResolvedValue({ reply: "Welcome! What does your company do?", completed: false }),
    })

    await runChannelIntake(input, deps)

    expect(deps.runOnboardingConversation).toHaveBeenCalledWith(
      expect.objectContaining({ isFirstMessage: true }),
    )
    expect(input.reply).toHaveBeenCalledWith("Welcome! What does your company do?")
    // The first mention anchors the thread with a Request so onboarding follow-up
    // replies resolve back here instead of being dropped.
    expect(deps.createRequest).toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
  })

  it("marks onboarding complete (company-level) when the conversation finishes", async () => {
    const input = makeInput({ kind: "slack.direct_message", surface: "im", text: "we do X" })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      runOnboardingConversation: vi
        .fn()
        .mockResolvedValue({ reply: "All set — @mention me in any channel.", completed: true }),
    })

    await runChannelIntake(input, deps)

    expect(deps.markOnboardingCompleted).toHaveBeenCalledWith(ClientId("client-1"))
    expect(deps.runIntake).not.toHaveBeenCalled()
  })

  it("replies with a fallback (and does not throw) when onboarding fails", async () => {
    const input = makeInput({ kind: "slack.direct_message", surface: "im", text: "hey" })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      runOnboardingConversation: vi.fn().mockRejectedValue(new Error("no structured data")),
    })

    await expect(runChannelIntake(input, deps)).resolves.toBeUndefined()

    // The person is never left hanging, onboarding stays incomplete for a retry,
    // and the failure does not bubble up to fail the whole event.
    expect(input.reply).toHaveBeenCalledTimes(1)
    expect(input.reply).toHaveBeenCalledWith(expect.stringContaining("hit a snag"))
    expect(deps.markOnboardingCompleted).not.toHaveBeenCalled()
  })

  it("continues onboarding on a thread reply that lands on the onboarding thread", async () => {
    const input = makeInput({
      kind: "slack.thread.reply",
      surface: "channel",
      text: "we do fintech",
    })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      // The onboarding thread was anchored with a Request on the first mention.
      getRequestByThread: vi.fn().mockResolvedValue(makeRequest()),
      runOnboardingConversation: vi
        .fn()
        .mockResolvedValue({ reply: "Got it — what's your website?", completed: false }),
    })

    await runChannelIntake(input, deps)

    // A continuation is not the first turn, so onboarding does not re-greet.
    expect(deps.runOnboardingConversation).toHaveBeenCalledWith(
      expect.objectContaining({ isFirstMessage: false }),
    )
    expect(input.reply).toHaveBeenCalledWith("Got it — what's your website?")
    expect(deps.createRequest).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
  })

  it("drops an untagged thread reply with no onboarding anchor (unrelated chatter)", async () => {
    const input = makeInput({ kind: "slack.thread.reply", surface: "channel" })
    const deps = makeDeps({
      getOnboardingStatus: vi.fn().mockResolvedValue(false),
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
    })

    await runChannelIntake(input, deps)

    expect(deps.runOnboardingConversation).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.createRequest).not.toHaveBeenCalled()
  })

  it("acknowledges a mention with an emoji react before running intake", async () => {
    const react = vi.fn().mockResolvedValue(undefined)
    const input = makeInput({ kind: "slack.mention", text: "<@U-BOT> hi", react })
    const deps = makeDeps({ getRequestByThread: vi.fn().mockResolvedValue(undefined) })

    await runChannelIntake(input, deps)

    expect(react).toHaveBeenCalledTimes(1)
    const reactOrder = react.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY
    const intakeOrder =
      (deps.runIntake as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0] ??
      Number.NEGATIVE_INFINITY
    expect(reactOrder).toBeLessThan(intakeOrder)
  })

  it("acknowledges an untagged thread reply that continues a Request", async () => {
    const react = vi.fn().mockResolvedValue(undefined)
    const input = makeInput({ kind: "slack.thread.reply", react })
    const deps = makeDeps({ getRequestByThread: vi.fn().mockResolvedValue(makeRequest()) })

    await runChannelIntake(input, deps)

    expect(react).toHaveBeenCalledTimes(1)
  })

  it("does not acknowledge an untagged thread reply with no matching Request", async () => {
    const react = vi.fn().mockResolvedValue(undefined)
    const input = makeInput({ kind: "slack.thread.reply", react })
    const deps = makeDeps({ getRequestByThread: vi.fn().mockResolvedValue(undefined) })

    await runChannelIntake(input, deps)

    expect(react).not.toHaveBeenCalled()
  })

  it("never fails the intake turn when the emoji react throws", async () => {
    const react = vi.fn().mockRejectedValue(new Error("missing_scope"))
    const input = makeInput({ kind: "slack.mention", text: "<@U-BOT> hi", react })
    const deps = makeDeps({ getRequestByThread: vi.fn().mockResolvedValue(undefined) })

    await expect(runChannelIntake(input, deps)).resolves.toBeUndefined()
    expect(deps.runIntake).toHaveBeenCalledTimes(1)
  })

  it("threads the raw Slack team id into intake for workspace-correct persona routing", async () => {
    // The resolved `event.workspaceId` is the internal Client Workspace id
    // (W-PROPAGANDA), which can never equal PROPAGANDA_WORKSPACE_ID. Persona
    // routing must instead key off the raw Slack team id threaded through
    // `slackTeamId`, so a review-channel mention can select the internal persona.
    const input = makeInput({
      kind: "slack.mention",
      slackTeamId: "T-PROPAGANDA",
      slackChannelId: "C-REVIEW",
      text: "<@U-BOT> review this campaign",
    })
    const deps = makeDeps({
      resolveClientWorkspace: vi.fn().mockResolvedValue({
        workspaceId: WorkspaceId("W-PROPAGANDA"),
        clientId: ClientId("client-internal"),
      }),
      getRequestByThread: vi.fn().mockResolvedValue(makeRequest({ channelId: "C-REVIEW" })),
    })

    await runChannelIntake(input, deps)

    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({ slackTeamId: "T-PROPAGANDA" }),
      input,
    )
  })

  it("shows the thinking status before replying on an intake turn", async () => {
    const beginThinking = vi.fn().mockResolvedValue(undefined)
    const reply = vi.fn().mockResolvedValue(undefined)
    const input = makeInput({ kind: "slack.mention", beginThinking, reply })
    const deps = makeDeps({
      runIntake: vi.fn().mockImplementation(async (_input, channel) => {
        await channel.reply("On it.")
        return { status: "Clarifying" }
      }),
    })

    await runChannelIntake(input, deps)

    expect(beginThinking).toHaveBeenCalledTimes(1)
    // The loading status must be shown before the reply lands, so Slack clears it
    // when the answer posts rather than the status appearing after the answer.
    const thinkOrder = beginThinking.mock.invocationCallOrder.at(0) ?? Number.POSITIVE_INFINITY
    const replyOrder = reply.mock.invocationCallOrder.at(0) ?? Number.NEGATIVE_INFINITY
    expect(thinkOrder).toBeLessThan(replyOrder)
  })

  it("runs the whole turn inside the per-thread lock, keyed by Slack coordinates", async () => {
    const order: string[] = []
    const input = makeInput({ kind: "slack.mention", text: "<@U-BOT> hi" })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockImplementation(async () => {
        order.push("read-request")
        return makeRequest()
      }),
      runIntake: vi.fn().mockImplementation(async () => {
        order.push("intake")
        return { status: "Clarifying" }
      }),
      withThreadLock: vi.fn(async (key, turn) => {
        expect(key).toEqual({
          slackTeamId: "T-CLIENT",
          channelId: "C-REQUESTS",
          threadId: "1710000000.000100",
        })
        order.push("lock-acquired")
        const result = await turn()
        order.push("lock-released")
        return result
      }),
    })

    await runChannelIntake(input, deps)

    // The Request read must happen INSIDE the lock: reading it before the lease
    // would reintroduce the stale-state race the lock exists to prevent.
    expect(order).toEqual(["lock-acquired", "read-request", "intake", "lock-released"])
  })

  it("does not show the thinking status for an ignored untagged thread reply", async () => {
    const beginThinking = vi.fn().mockResolvedValue(undefined)
    const input = makeInput({ kind: "slack.thread.reply", beginThinking })
    const deps = makeDeps({
      getRequestByThread: vi.fn().mockResolvedValue(undefined),
    })

    await runChannelIntake(input, deps)

    expect(beginThinking).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
  })
})

describe("resolveThreadMessages", () => {
  const triggering = [
    { userId: "U-CLIENT", text: "get started on the rebrand", timestamp: "3", isBot: false },
  ]
  const fullHistory = [
    {
      userId: "U-CLIENT",
      text: "quick rebrand for a client, starting August",
      timestamp: "1",
      isBot: false,
    },
    { userId: "B-BOT", text: "what does your company do?", timestamp: "2", isBot: true },
    { userId: "U-CLIENT", text: "get started on the rebrand", timestamp: "3", isBot: false },
  ]

  it("prefers the full thread history so earlier details are never dropped", async () => {
    const messages = await resolveThreadMessages({
      threadMessages: triggering,
      fetchThreadHistory: vi.fn().mockResolvedValue(fullHistory),
    })
    expect(messages).toEqual(fullHistory)
  })

  it("falls back to the triggering message when history fetch fails", async () => {
    const messages = await resolveThreadMessages({
      threadMessages: triggering,
      fetchThreadHistory: vi.fn().mockRejectedValue(new Error("missing_scope")),
    })
    expect(messages).toEqual(triggering)
  })

  it("falls back when history comes back empty", async () => {
    const messages = await resolveThreadMessages({
      threadMessages: triggering,
      fetchThreadHistory: vi.fn().mockResolvedValue([]),
    })
    expect(messages).toEqual(triggering)
  })

  it("uses the triggering message when the transport has no history fetch", async () => {
    const messages = await resolveThreadMessages({ threadMessages: triggering })
    expect(messages).toEqual(triggering)
  })
})
