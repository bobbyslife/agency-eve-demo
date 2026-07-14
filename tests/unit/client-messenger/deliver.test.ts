import { describe, expect, it, vi } from "vitest"
import {
  buildClientApprovalMessage,
  type DeliverApprovedMessageDeps,
  type DeliverApprovedMessageInput,
  deliverApprovedMessage,
} from "../../../src/client-messenger/deliver"
import { InvalidStateTransitionError, NotFoundError } from "../../../src/shared/errors"
import type { Quote, Request } from "../../../src/shared/types"
import { QuoteId, RequestId, VendorId, WorkspaceId } from "../../../src/shared/types"

const REQUEST_ID = RequestId("req-1")
const QUOTE_ID = QuoteId("quote-1")
const QUOTE_URL = "https://app.test/q/quote-1"

function makeRequest(status: Request["status"] = "ApprovedNextStep"): Request {
  return {
    id: REQUEST_ID,
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    status,
    context: {},
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QUOTE_ID,
    requestId: REQUEST_ID,
    vendorId: VendorId("vendor-1"),
    scope: "Brand strategy sprint",
    timeline: "2 weeks",
    price: "$22k",
    tiers: [],
    assumptions: ["Client provides assets"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<DeliverApprovedMessageDeps> = {}): DeliverApprovedMessageDeps {
  return {
    getRequestById: vi.fn().mockResolvedValue(makeRequest()),
    getLatestQuoteForRequest: vi.fn().mockResolvedValue(makeQuote()),
    getQuoteById: vi.fn().mockResolvedValue(makeQuote()),
    getSlackTokenForWorkspace: vi.fn().mockResolvedValue("xoxb-workspace-W-123"),
    ensureQuotePageReady: vi.fn().mockResolvedValue(QUOTE_URL),
    quotePageUrl: vi.fn().mockReturnValue(QUOTE_URL),
    postMessage: vi.fn().mockResolvedValue(undefined),
    transition: vi.fn().mockResolvedValue(undefined),
    markQuoteSent: vi.fn().mockResolvedValue(undefined),
    logActivity: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function makeInput(): DeliverApprovedMessageInput {
  return { requestId: REQUEST_ID }
}

describe("deliverApprovedMessage", () => {
  it("posts the standard approved message into the client thread", async () => {
    const deps = makeDeps()

    await deliverApprovedMessage(makeInput(), deps)

    expect(deps.postMessage).toHaveBeenCalledTimes(1)
    const postArg = (deps.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]
    expect(postArg).toMatchObject({
      channelId: "C-123",
      threadTs: "T-123",
      text: buildClientApprovalMessage(QUOTE_URL),
    })
    const text = (postArg as { text: string }).text
    expect(text).toContain(QUOTE_URL)
    expect(text).toContain("your quote is ready")
  })

  it("hosts the quote page before posting the link", async () => {
    const calls: string[] = []
    const deps = makeDeps({
      ensureQuotePageReady: vi.fn(async () => {
        calls.push("ensure")
        return QUOTE_URL
      }),
      postMessage: vi.fn(async () => {
        calls.push("post")
      }),
    })

    await deliverApprovedMessage(makeInput(), deps)

    expect(deps.ensureQuotePageReady).toHaveBeenCalledWith(makeQuote())
    // The page must be ready BEFORE the link is posted.
    expect(calls).toEqual(["ensure", "post"])
  })

  it("posts with the client workspace's resolved bot token", async () => {
    const deps = makeDeps()

    await deliverApprovedMessage(makeInput(), deps)

    expect(deps.getSlackTokenForWorkspace).toHaveBeenCalledWith(WorkspaceId("W-123"))
    const postArg = (deps.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]
    expect(postArg).toMatchObject({ token: "xoxb-workspace-W-123" })
  })

  it("falls back to the env token (undefined) when no install is on record", async () => {
    const deps = makeDeps({ getSlackTokenForWorkspace: vi.fn().mockResolvedValue(null) })

    await deliverApprovedMessage(makeInput(), deps)

    const postArg = (deps.postMessage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]
    expect(postArg).not.toHaveProperty("token")
  })

  it("aborts delivery without posting when the page can't be generated", async () => {
    const deps = makeDeps({
      ensureQuotePageReady: vi.fn().mockRejectedValue(new Error("LLM down")),
    })

    // We must never share a link to a page that isn't ready: a generation
    // failure aborts delivery rather than posting a broken link.
    await expect(deliverApprovedMessage(makeInput(), deps)).rejects.toThrow("LLM down")
    expect(deps.postMessage).not.toHaveBeenCalled()
    expect(deps.markQuoteSent).not.toHaveBeenCalled()
    expect(deps.transition).not.toHaveBeenCalled()
  })

  it("marks the Quote as sent and transitions to SentToClient", async () => {
    const deps = makeDeps()

    await deliverApprovedMessage(makeInput(), deps)

    expect(deps.markQuoteSent).toHaveBeenCalledWith(QUOTE_ID, expect.any(Date))

    expect(deps.transition).toHaveBeenCalledWith({
      requestId: REQUEST_ID,
      from: "ApprovedNextStep",
      to: "SentToClient",
      actor: "system:client-messenger",
      note: "Delivered approved client-facing message",
    })
  })

  it("records a client-message.delivered audit entry", async () => {
    const deps = makeDeps()

    await deliverApprovedMessage(makeInput(), deps)

    expect(deps.logActivity).toHaveBeenCalledWith(
      "system:client-messenger",
      "client-message.delivered",
      "request",
      REQUEST_ID,
      expect.objectContaining({ quoteId: QUOTE_ID }),
    )
  })

  it("throws NotFoundError when the Request does not exist", async () => {
    const deps = makeDeps({ getRequestById: vi.fn().mockResolvedValue(undefined) })

    await expect(deliverApprovedMessage(makeInput(), deps)).rejects.toBeInstanceOf(NotFoundError)
  })

  it("throws InvalidStateTransitionError when the Request is not ApprovedNextStep", async () => {
    const deps = makeDeps({
      getRequestById: vi.fn().mockResolvedValue(makeRequest("InternalReview")),
    })

    await expect(deliverApprovedMessage(makeInput(), deps)).rejects.toBeInstanceOf(
      InvalidStateTransitionError,
    )
  })

  it("throws NotFoundError when no Quote exists", async () => {
    const deps = makeDeps({ getLatestQuoteForRequest: vi.fn().mockResolvedValue(undefined) })

    await expect(deliverApprovedMessage(makeInput(), deps)).rejects.toBeInstanceOf(NotFoundError)
  })

  it("does not post anything when the Request is in the wrong state", async () => {
    const deps = makeDeps({
      getRequestById: vi.fn().mockResolvedValue(makeRequest("InternalReview")),
    })

    await expect(deliverApprovedMessage(makeInput(), deps)).rejects.toThrow()

    expect(deps.postMessage).not.toHaveBeenCalled()
    expect(deps.transition).not.toHaveBeenCalled()
  })

  it("hands over the quote page link without embedding a booking link", () => {
    const message = buildClientApprovalMessage(QUOTE_URL)
    expect(message).toContain(QUOTE_URL)
    expect(message).toContain("your quote is ready")
    // The booking CTA lives on the quote page, so the Slack message must carry
    // only the quote link — no second/booking url.
    expect(message.match(/https?:\/\//g) ?? []).toHaveLength(1)
  })

  it("invites the client to ask questions in-thread and points the CTA to the quote page", () => {
    const message = buildClientApprovalMessage(QUOTE_URL)
    // The only URL in the copy is the quote link itself; the booking CTA lives on
    // the quote page, so no booking link is embedded in the Slack message.
    expect(message).not.toContain("http://")
    expect(message).not.toContain("calendly")
    expect(message).toContain("reply here")
  })
})
