import { afterEach, describe, expect, it, vi } from "vitest"
import {
  type IntakeAgentDependencies,
  normalizeIntakeModelId,
  type RunIntakeInput,
  resolveIntakeMode,
  runIntake,
} from "../../../src/intake/agent"
import type { IntakeContext } from "../../../src/intake/context"
import type { IntakeLlm, PartialBrief } from "../../../src/intake/questions"
import { createLifecycleManager } from "../../../src/lifecycle/manager"
import type { Brief, Request, ResearchNote, SlackDomainEvent } from "../../../src/shared/types"
import {
  BriefId,
  ClientId as makeClientId,
  RequestId as makeRequestId,
  WorkspaceId as makeWorkspaceId,
} from "../../../src/shared/types"
import { createFakeStore } from "../../helpers/fake-store"

function makeEvent(overrides: Partial<SlackDomainEvent> = {}): SlackDomainEvent {
  return {
    kind: "slack.mention",
    workspaceId: makeWorkspaceId("T-123"),
    channelId: "C-123",
    threadId: "1234567890.0001",
    messageId: "1234567890.0001",
    userId: "U-123",
    text: "hello Agency",
    timestamp: "1234567890.0001",
    ...overrides,
  }
}

function makeRequest(status: Request["status"], context: Record<string, unknown> = {}): Request {
  return {
    id: makeRequestId("req-123"),
    workspaceId: makeWorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "1234567890.0001",
    status,
    context,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

const emptyContext: IntakeContext = {
  threadMessages: [],
  recentChannelMessages: [],
  memorySnippets: [],
  researchNotes: [],
}

function makeLlm(overrides: Partial<IntakeLlm> = {}): IntakeLlm {
  return {
    generateQuestion: vi.fn().mockResolvedValue({
      missingFields: ["goal"],
      question: "What is the goal?",
      updatedBrief: {},
      researchTopics: [],
    }),
    generateSummary: vi.fn().mockResolvedValue({
      brief: { goal: "Landing page redesign" },
      summary: "Brief summary",
      confirmed: false,
    }),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<IntakeAgentDependencies> = {}): IntakeAgentDependencies {
  return {
    buildContext: vi.fn().mockResolvedValue(emptyContext),
    llm: () => makeLlm(),
    transition: vi.fn().mockResolvedValue(undefined),
    sendThreadReply: vi.fn().mockResolvedValue({ ok: true }),
    runResearchPass: vi.fn().mockResolvedValue([]),
    saveConfirmedBrief: vi.fn().mockResolvedValue({
      brief: {
        id: BriefId("brief-123"),
        requestId: makeRequestId("req-123"),
        goal: "Landing page redesign",
        createdAt: new Date(),
        updatedAt: new Date(),
      } as Brief,
      isNew: true,
    }),
    updateRequestContext: vi.fn().mockResolvedValue(undefined),
    onBriefConfirmed: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("runIntake", () => {
  it("ignores requests that are not in an intake status", async () => {
    const input: RunIntakeInput = {
      event: makeEvent(),
      request: makeRequest("BriefConfirmed"),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps()

    const result = await runIntake(input, deps)

    expect(result.status).toBe("ignored")
    expect(deps.buildContext).not.toHaveBeenCalled()
  })

  it("asks the first question and transitions Mentioned → Clarifying", async () => {
    const input: RunIntakeInput = {
      event: makeEvent(),
      request: makeRequest("Mentioned"),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps()

    const result = await runIntake(input, deps)

    expect(deps.transition).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: input.request.id,
        from: "Mentioned",
        to: "Clarifying",
      }),
    )
    expect(deps.sendThreadReply).toHaveBeenCalledWith(input.event, "What is the goal?")
    expect(deps.updateRequestContext).toHaveBeenCalled()
    expect(result.status).toBe("Clarifying")
  })

  it("uses the stored partial brief to ask the next missing question", async () => {
    const input: RunIntakeInput = {
      event: makeEvent({ text: "Web design work" }),
      request: makeRequest("Clarifying", {
        intake: {
          partialBrief: { goal: "Landing page redesign" },
        },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateQuestion: vi.fn().mockResolvedValue({
            missingFields: ["serviceCategory"],
            question: "What service category?",
            updatedBrief: { goal: "Landing page redesign", serviceCategory: "Web design" },
            researchTopics: [],
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(deps.sendThreadReply).toHaveBeenCalledWith(input.event, "What service category?")
    expect(result.status).toBe("Clarifying")
  })

  it("presents a summary when all lean fields are collected", async () => {
    const partialBrief: PartialBrief = {
      goal: "Landing page redesign",
      serviceCategory: "Web design",
      deliverables: "Figma + code",
      deadline: "End of month",
      budgetSignal: "$5-10k",
    }
    const input: RunIntakeInput = {
      event: makeEvent(),
      request: makeRequest("Clarifying", { intake: { partialBrief } }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: partialBrief,
            summary: "Summary of the brief",
            confirmed: false,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(deps.sendThreadReply).toHaveBeenCalledWith(input.event, "Summary of the brief")
    expect(deps.updateRequestContext).toHaveBeenCalledWith(
      input.request.id,
      expect.objectContaining({
        intake: expect.objectContaining({ pendingSummary: "Summary of the brief" }),
      }),
    )
    expect(result.status).toBe("Clarifying")
    expect(result.summary).toBe("Summary of the brief")
  })

  it("plays back instead of re-asking when the client defers the budget", async () => {
    // The open-budget loop: four fields answered, budget handed back. The gate
    // must treat the deferred budget as resolved and move to playback rather
    // than asking for a number again.
    const summary = vi.fn().mockResolvedValue({
      brief: {},
      summary: "Here's what I'm hearing — budget: you'd like us to scope a range.",
      confirmed: false,
    })
    const input: RunIntakeInput = {
      event: makeEvent({ text: "you get us the ranges" }),
      request: makeRequest("Clarifying", {
        intake: {
          partialBrief: {
            goal: "Launch video",
            serviceCategory: "Brand & web",
            deliverables: "30-60s launch video",
            deadline: "Two weeks",
          },
        },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          // The model records the budget as deferred rather than extracting a number.
          generateQuestion: vi.fn().mockResolvedValue({
            missingFields: ["budgetSignal"],
            question: "What's your budget?",
            updatedBrief: { deferredFields: ["budgetSignal"] },
            deferredFields: ["budgetSignal"],
            researchTopics: [],
          }),
          generateSummary: summary,
        }),
    })

    const result = await runIntake(input, deps)

    // Summary path, not another question.
    expect(summary).toHaveBeenCalledOnce()
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      input.event,
      expect.stringContaining("scope a range"),
    )
    expect(deps.sendThreadReply).not.toHaveBeenCalledWith(input.event, "What's your budget?")
    expect(result.status).toBe("Clarifying")
  })

  it("discards the stored draft and resets when the client disowns the recap", async () => {
    // The stale-draft incident: a recap built from someone else's test data was
    // disowned by the client, but "let me reset" was prose only — the draft
    // survived and resurfaced turns later. A restart must durably clear
    // `context.intake` so no later turn can replay the dead draft.
    const staleBrief: PartialBrief = {
      goal: "60-second app video",
      serviceCategory: "Launch content",
      deliverables: "One 60s video",
      deadline: "Two weeks",
      budgetSignal: "$500",
    }
    const input: RunIntakeInput = {
      event: makeEvent({ text: "I don't think I mentioned either of them?" }),
      request: makeRequest("Clarifying", {
        intake: { partialBrief: staleBrief, pendingSummary: "here's what I'm hearing…" },
        otherKey: "untouched",
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: {},
            summary: "My miss — let's start clean. What are you looking to get made?",
            confirmed: false,
            restart: true,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    // The draft is cleared durably (intake key gone, other context preserved)…
    expect(deps.updateRequestContext).toHaveBeenCalledWith(input.request.id, {
      otherKey: "untouched",
    })
    // …the state write lands before the reply, and exactly one reply goes out.
    const updateOrder = (deps.updateRequestContext as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0]
    const replyOrder = (deps.sendThreadReply as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0]
    expect(updateOrder).toBeLessThan(replyOrder ?? Number.NEGATIVE_INFINITY)
    expect(deps.sendThreadReply).toHaveBeenCalledTimes(1)
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      input.event,
      expect.stringContaining("start clean"),
    )
    // Nothing gets confirmed or saved from a disowned draft.
    expect(deps.saveConfirmedBrief).not.toHaveBeenCalled()
    expect(result.status).toBe("Clarifying")
  })

  it("still confirms when the summary LLM sets both confirmed and restart (confirm wins)", async () => {
    // Defensive: a contradictory LLM output must not discard a brief the
    // client just approved. `confirmed` takes precedence over `restart`.
    const partialBrief: PartialBrief = {
      goal: "Rebrand",
      serviceCategory: "Brand & web",
      deliverables: "Brand system",
      deadline: "August",
      budgetSignal: "open",
    }
    const input: RunIntakeInput = {
      event: makeEvent({ text: "yes that's right" }),
      request: makeRequest("Clarifying", {
        intake: { partialBrief, pendingSummary: "here's what I'm hearing…" },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: partialBrief,
            summary: "Locked in — turning this into a brief for the team.",
            confirmed: true,
            restart: true,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(deps.saveConfirmedBrief).toHaveBeenCalled()
    expect(result.status).toBe("BriefConfirmed")
  })

  it("confirms the Brief when the summary LLM marks the playback approved", async () => {
    const partialBrief: PartialBrief = {
      goal: "Landing page redesign",
      serviceCategory: "Web design",
      deliverables: "Figma + code",
      deadline: "End of month",
      budgetSignal: "$5-10k",
    }
    const input: RunIntakeInput = {
      event: makeEvent({ text: "lgtm" }),
      request: makeRequest("Clarifying", {
        intake: { partialBrief, pendingSummary: "Summary of the brief" },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: partialBrief,
            summary: "Perfect — got it. Turning this into a brief for the team now.",
            confirmed: true,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(deps.saveConfirmedBrief).toHaveBeenCalledWith(input.request.id, partialBrief)
    expect(deps.transition).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: input.request.id,
        from: "Clarifying",
        to: "BriefConfirmed",
      }),
    )
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      input.event,
      expect.stringContaining("got it"),
    )
    // Intake state is cleared so later stray messages fall out of the loop.
    expect(deps.updateRequestContext).toHaveBeenCalledWith(
      input.request.id,
      expect.not.objectContaining({ intake: expect.anything() }),
    )
    // The confirmed Brief is handed off to quote drafting + admin review.
    expect(deps.onBriefConfirmed).toHaveBeenCalledWith(
      input.request.id,
      expect.objectContaining({ id: BriefId("brief-123") }),
    )
    expect(result.status).toBe("BriefConfirmed")
  })

  it("still confirms when the quote/admin handoff fails (best-effort)", async () => {
    const partialBrief: PartialBrief = {
      goal: "Landing page redesign",
      serviceCategory: "Web design",
      deliverables: "Figma + code",
      deadline: "End of month",
      budgetSignal: "$5-10k",
    }
    const input: RunIntakeInput = {
      event: makeEvent({ text: "lgtm" }),
      request: makeRequest("Clarifying", {
        intake: { partialBrief, pendingSummary: "Summary of the brief" },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      onBriefConfirmed: vi.fn().mockRejectedValue(new Error("Eve quote subagent unreachable")),
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: partialBrief,
            summary: "Perfect — got it.",
            confirmed: true,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    // A failing handoff must not break the client turn: the Brief is still
    // saved and confirmed.
    expect(deps.saveConfirmedBrief).toHaveBeenCalled()
    expect(deps.onBriefConfirmed).toHaveBeenCalled()
    expect(result.status).toBe("BriefConfirmed")
  })

  it("does not transition or trigger quote drafting when it loses the Brief race", async () => {
    const partialBrief: PartialBrief = {
      goal: "Landing page redesign",
      serviceCategory: "Web design",
      deliverables: "Figma + code",
      deadline: "End of month",
      budgetSignal: "$5-10k",
    }
    const input: RunIntakeInput = {
      event: makeEvent({ text: "lgtm" }),
      request: makeRequest("Clarifying", {
        intake: { partialBrief, pendingSummary: "Summary of the brief" },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      saveConfirmedBrief: vi.fn().mockResolvedValue({
        brief: {
          id: BriefId("brief-existing"),
          requestId: makeRequestId("req-123"),
          goal: "Landing page redesign",
          createdAt: new Date(),
          updatedAt: new Date(),
        } as Brief,
        isNew: false,
      }),
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: partialBrief,
            summary: "Perfect — got it.",
            confirmed: true,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(result.status).toBe("BriefConfirmed")
    expect(deps.transition).not.toHaveBeenCalled()
    expect(deps.updateRequestContext).not.toHaveBeenCalled()
    expect(deps.onBriefConfirmed).not.toHaveBeenCalled()
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      input.event,
      expect.stringContaining("got it"),
    )
  })

  it("keeps waiting when the summary LLM has not marked the playback approved", async () => {
    const input: RunIntakeInput = {
      event: makeEvent({ text: "Change the deadline" }),
      request: makeRequest("Clarifying", {
        intake: {
          partialBrief: { goal: "Landing page redesign" },
          pendingSummary: "Summary of the brief",
        },
      }),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateSummary: vi.fn().mockResolvedValue({
            brief: { goal: "Landing page redesign" },
            summary: "Got it — what should I tweak?",
            confirmed: false,
          }),
        }),
    })

    const result = await runIntake(input, deps)

    expect(deps.saveConfirmedBrief).not.toHaveBeenCalled()
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      input.event,
      expect.stringContaining("what should I tweak"),
    )
    expect(deps.updateRequestContext).toHaveBeenCalledWith(
      input.request.id,
      expect.objectContaining({
        intake: expect.objectContaining({ pendingSummary: "Got it — what should I tweak?" }),
      }),
    )
    expect(result.status).toBe("Clarifying")
  })

  it("runs a Research Pass when the LLM requests research topics", async () => {
    const input: RunIntakeInput = {
      event: makeEvent(),
      request: makeRequest("Clarifying"),
      clientId: makeClientId("client-1"),
    }
    const researchNotes: ResearchNote[] = [
      {
        id: "note-1",
        requestId: input.request.id,
        topic: "Webflow pricing",
        finding: "Basic plan is $14/mo",
        confidence: "high",
        createdAt: new Date(),
      },
    ]
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateQuestion: vi.fn().mockResolvedValue({
            missingFields: ["budgetSignal"],
            question: "What is the budget?",
            updatedBrief: {},
            researchTopics: [{ topic: "Webflow pricing", query: "Webflow site plan pricing" }],
          }),
        }),
      runResearchPass: vi.fn().mockResolvedValue(researchNotes),
    })

    const result = await runIntake(input, deps)

    expect(deps.transition).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Clarifying", to: "Researching" }),
    )
    expect(deps.runResearchPass).toHaveBeenCalledWith(input.request.id, [
      { topic: "Webflow pricing", query: "Webflow site plan pricing" },
    ])
    expect(deps.transition).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Researching", to: "Clarifying" }),
    )
    expect(deps.sendThreadReply).toHaveBeenCalledWith(input.event, "What is the budget?")
    expect(result.status).toBe("Clarifying")
  })

  it("completes the research detour against the real lifecycle transition table", async () => {
    // Regression guard for the bug where the lifecycle graph was missing the
    // Clarifying → Researching edge. The unit test above mocks deps.transition
    // as a no-op, so it never exercised the real table. Here we wire the actual
    // lifecycle manager (backed by an in-memory store) so a missing edge would
    // throw InvalidStateTransitionError, exactly as it did in production.
    const seeded = makeRequest("Clarifying")
    const { store, requests } = createFakeStore([seeded])
    const manager = createLifecycleManager(store)

    const input: RunIntakeInput = {
      event: makeEvent(),
      request: seeded,
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      transition: manager.transition,
      llm: () =>
        makeLlm({
          generateQuestion: vi.fn().mockResolvedValue({
            missingFields: ["budgetSignal"],
            question: "What is the budget?",
            updatedBrief: {},
            researchTopics: [{ topic: "Webflow pricing", query: "Webflow site plan pricing" }],
          }),
        }),
      runResearchPass: vi.fn().mockResolvedValue([]),
    })

    const result = await runIntake(input, deps)

    // The detour ran Clarifying → Researching → Clarifying through the real
    // table without throwing, and the Request ends back in Clarifying.
    expect(result.status).toBe("Clarifying")
    expect(requests[0]?.status).toBe("Clarifying")
  })

  it("recovers and still asks the question when the Research Pass fails", async () => {
    const input: RunIntakeInput = {
      event: makeEvent(),
      request: makeRequest("Clarifying"),
      clientId: makeClientId("client-1"),
    }
    const deps = makeDeps({
      llm: () =>
        makeLlm({
          generateQuestion: vi.fn().mockResolvedValue({
            missingFields: ["budgetSignal"],
            question: "What is the budget?",
            updatedBrief: {},
            researchTopics: [{ topic: "Flynet", query: "Flynet restaurant membership API" }],
          }),
        }),
      runResearchPass: vi.fn().mockRejectedValue(new Error("Eve research subagent unreachable")),
    })

    const result = await runIntake(input, deps)

    // The failing research pass must not abort the turn: status recovers to
    // Clarifying and the client still gets the follow-up question.
    expect(deps.transition).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Researching", to: "Clarifying" }),
    )
    expect(deps.sendThreadReply).toHaveBeenCalledWith(input.event, "What is the budget?")
    expect(result.status).toBe("Clarifying")
  })
})

describe("normalizeIntakeModelId", () => {
  it("uses the direct Anthropic model id by default", () => {
    expect(normalizeIntakeModelId(undefined)).toBe("claude-opus-4-8")
  })

  it("converts the old Gateway default into the direct Anthropic model id", () => {
    expect(normalizeIntakeModelId("anthropic/claude-sonnet-4")).toBe("claude-opus-4-8")
  })

  it("strips the Anthropic Gateway provider prefix from configured models", () => {
    expect(normalizeIntakeModelId("anthropic/claude-sonnet-4-6")).toBe("claude-sonnet-4-6")
  })
})

describe("resolveIntakeMode", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("returns internal only for the configured review channel inside the Propaganda Workspace", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ workspaceId: makeWorkspaceId("T-PROPAGANDA"), channelId: "C-REVIEW" })
    expect(resolveIntakeMode(event)).toBe("internal")
  })

  it("returns client when a Client Workspace uses the same channel id", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ workspaceId: makeWorkspaceId("T-CLIENT"), channelId: "C-REVIEW" })
    expect(resolveIntakeMode(event)).toBe("client")
  })

  it("returns client for non-review channels inside the Propaganda Workspace", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({
      workspaceId: makeWorkspaceId("T-PROPAGANDA"),
      channelId: "C-GENERAL",
    })
    expect(resolveIntakeMode(event)).toBe("client")
  })

  it("lets AGENCY_INTAKE_MODE override the channel decision in local development", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "internal")
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ channelId: "C-123" })
    expect(resolveIntakeMode(event)).toBe("internal")
  })

  it("ignores AGENCY_INTAKE_MODE in production", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "internal")
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ workspaceId: makeWorkspaceId("T-CLIENT"), channelId: "C-123" })
    expect(resolveIntakeMode(event)).toBe("client")
  })

  it("uses the explicit Slack team id over event.workspaceId when provided", () => {
    // The self-hosted eve channel sets event.workspaceId to the internal Client
    // Workspace record id (never a Slack `T…` id) and threads the real Slack
    // team id separately, so a review-channel mention must route internal.
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ workspaceId: makeWorkspaceId("W-PROPAGANDA"), channelId: "C-REVIEW" })
    expect(resolveIntakeMode(event, "T-PROPAGANDA")).toBe("internal")
  })

  it("returns client for a non-review channel even with the Propaganda Slack team id", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({
      workspaceId: makeWorkspaceId("W-PROPAGANDA"),
      channelId: "C-GENERAL",
    })
    expect(resolveIntakeMode(event, "T-PROPAGANDA")).toBe("client")
  })

  it("returns client when the explicit Slack team id is a client workspace", () => {
    vi.stubEnv("AGENCY_INTAKE_MODE", "")
    vi.stubEnv("PROPAGANDA_WORKSPACE_ID", "T-PROPAGANDA")
    vi.stubEnv("PROPAGANDA_REVIEW_CHANNEL_ID", "C-REVIEW")

    const event = makeEvent({ workspaceId: makeWorkspaceId("W-CLIENT"), channelId: "C-REVIEW" })
    expect(resolveIntakeMode(event, "T-CLIENT")).toBe("client")
  })
})
