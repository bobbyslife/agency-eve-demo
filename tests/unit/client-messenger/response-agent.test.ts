import { describe, expect, it, vi } from "vitest"
import {
  type ClientResponseContext,
  type ClientResponseDeps,
  type ClientResponseInput,
  type ClientResponseLlm,
  type ClientResponseResult,
  runClientResponse,
} from "../../../src/agents/client-response-agent"
import { buildClientApprovalMessage } from "../../../src/client-messenger/deliver"
import { quotePageUrl } from "../../../src/quote/page/url"
import type { Quote, Request, SlackDomainEvent } from "../../../src/shared/types"
import { ClientId, QuoteId, RequestId, VendorId, WorkspaceId } from "../../../src/shared/types"

const REQUEST_ID = RequestId("req-1")
const QUOTE_ID = QuoteId("quote-1")

function makeRequest(): Request {
  return {
    id: REQUEST_ID,
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    status: "SentToClient",
    context: {},
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  const base: Quote = {
    id: QUOTE_ID,
    requestId: REQUEST_ID,
    vendorId: VendorId("vendor-1"),
    scope: "Brand strategy sprint",
    timeline: "2 weeks",
    price: "$22k",
    tiers: [],
    assumptions: ["Client provides assets"],
    uncertainty: [],
    internalNote: "Greenlit on the call",
    approvedAt: new Date("2026-01-02"),
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
  return { ...base, ...overrides }
}

function makeEvent(text: string): SlackDomainEvent {
  return {
    kind: "slack.thread.reply",
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    messageId: "M-123",
    userId: "U-123",
    text,
    timestamp: "1234567890.0001",
  }
}

function makeInput(text: string): ClientResponseInput {
  return {
    event: makeEvent(text),
    request: makeRequest(),
    clientId: ClientId("client-1"),
  }
}

/** A fake LLM that returns a fixed result and records the context it was given. */
function makeLlm(
  result: ClientResponseResult,
): ClientResponseLlm & { calls: ClientResponseContext[] } {
  const calls: ClientResponseContext[] = []
  return {
    calls,
    generateResponse: vi.fn(async (context: ClientResponseContext) => {
      calls.push(context)
      return result
    }),
  }
}

function makeDeps(overrides: Partial<ClientResponseDeps> = {}): ClientResponseDeps {
  return {
    getLatestQuoteForRequest: vi.fn().mockResolvedValue(makeQuote()),
    llm: makeLlm({ kind: "respond", text: "Sure thing." }),
    ...overrides,
  }
}

describe("runClientResponse", () => {
  it("routes to Intake Agent when the quote is not yet approved — without calling the LLM", async () => {
    const { approvedAt: _approvedAt, ...unapprovedQuote } = makeQuote()
    const llm = makeLlm({ kind: "respond", text: "should not be used" })
    const deps = makeDeps({
      getLatestQuoteForRequest: vi.fn().mockResolvedValue(unapprovedQuote),
      llm,
    })

    const result = await runClientResponse(makeInput("Quick question"), deps)

    expect(result.kind).toBe("routeToIntake")
    expect(llm.generateResponse).not.toHaveBeenCalled()
  })

  it("hands the LLM only the client question and the approved message, never the internal note", async () => {
    const llm = makeLlm({ kind: "respond", text: "All good — see the next steps above." })
    const deps = makeDeps({ llm })

    await runClientResponse(makeInput("What happens next?"), deps)

    expect(llm.calls).toHaveLength(1)
    const [context] = llm.calls
    expect(context?.question).toBe("What happens next?")
    expect(context?.approvedMessage).toBe(buildClientApprovalMessage(quotePageUrl(QUOTE_ID)))
    expect(context?.approvedMessage).not.toContain("Internal note")
  })

  it("passes the LLM's respond result straight through", async () => {
    const llm = makeLlm({ kind: "respond", text: "Here's what happens next." })
    const deps = makeDeps({ llm })

    const result = await runClientResponse(makeInput("What happens next?"), deps)

    expect(result).toEqual({ kind: "respond", text: "Here's what happens next." })
  })

  it("passes the LLM's routeToIntake decision straight through", async () => {
    const llm = makeLlm({ kind: "routeToIntake", reason: "client asked to change the scope" })
    const deps = makeDeps({ llm })

    const result = await runClientResponse(makeInput("Can we change the scope?"), deps)

    expect(result).toEqual({ kind: "routeToIntake", reason: "client asked to change the scope" })
  })
})
