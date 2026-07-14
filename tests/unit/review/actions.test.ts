import { describe, expect, it, vi } from "vitest"
import { createLifecycleManager } from "../../../src/lifecycle/manager"
import { handleReviewAction, type ReviewActionDeps } from "../../../src/review/actions"
import { StaleReviewActionError, ValidationError } from "../../../src/shared/errors"
import type { Brief, Quote, Request } from "../../../src/shared/types"
import { QuoteId, RequestId, VendorId } from "../../../src/shared/types"
import { createFakeStore, makeTestIds } from "../../helpers/fake-store"

const ADMIN_ID = "U-ADMIN"

function makeRequest(status: Request["status"] = "InternalReview"): Request {
  const ids = makeTestIds()
  return {
    id: RequestId("req-1"),
    workspaceId: ids.workspaceId,
    channelId: ids.channelId,
    threadId: ids.threadId,
    status,
    context: {},
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QuoteId("quote-1"),
    requestId: RequestId("req-1"),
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

function makeBrief(): Brief {
  return {
    id: "brief-1" as never,
    requestId: RequestId("req-1"),
    goal: "Build a brand strategy",
    serviceCategory: "brand strategy",
    deliverables: "Positioning framework",
    deadline: "End of quarter",
    budgetSignal: "$20k–$30k",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeDeps(
  status: Request["status"] = "InternalReview",
  quoteOverrides: Partial<Quote> = {},
) {
  const { store, requests } = createFakeStore([makeRequest(status)])
  const manager = createLifecycleManager(store)
  const updatedQuotes: { quoteId: string; updates: Record<string, unknown> }[] = []

  const deps: ReviewActionDeps = {
    getRequestById: manager.getRequestById,
    transition: manager.transition,
    deliverApprovedMessage: vi.fn().mockResolvedValue(undefined),
    getQuoteById: vi.fn().mockResolvedValue(makeQuote(quoteOverrides)),
    findVendorById: vi.fn().mockResolvedValue({
      id: VendorId("vendor-1"),
      name: "Test Vendor",
      active: true,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    }),
    updateQuote: vi.fn(async (_actor, quoteId, updates) => {
      updatedQuotes.push({ quoteId: quoteId as string, updates })
    }),
    publishReview: vi.fn().mockResolvedValue({
      channelId: "C-REVIEW",
      threadId: "1234.9999",
      messageId: "1234.9999",
    }),
    findBriefByRequestId: vi.fn().mockResolvedValue(makeBrief()),
    retrieveCorpus: vi.fn().mockResolvedValue({ services: [], pastQuotes: [] }),
    draftQuote: vi.fn().mockResolvedValue({
      vendorId: VendorId("vendor-1"),
      scope: "Updated scope",
      timeline: "3 weeks",
      price: "$25k",
      tiers: [
        {
          name: "Comprehensive",
          summary: "Everything",
          deliverables: ["All the work"],
          price: "$25k",
          timeline: "3 weeks",
        },
      ],
      assumptions: ["Updated assumption"],
      uncertainty: ["Updated uncertainty"],
    }),
  }

  return { deps, requests, updatedQuotes }
}

const reviewThread = { channelId: "C-REVIEW", threadId: "1234.5678", messageId: "1234.5678" }

describe("handleReviewAction", () => {
  it("approve: transitions the request and triggers delivery", async () => {
    const { deps, updatedQuotes } = makeDeps()

    const result = await handleReviewAction(
      {
        kind: "approve",
        actor: ADMIN_ID,
        requestId: RequestId("req-1"),
        quoteId: QuoteId("quote-1"),
        reviewThread,
      },
      deps,
    )

    expect(result.status).toBe("SentToClient")
    expect(updatedQuotes).toHaveLength(1)
    expect(updatedQuotes[0]?.updates).toMatchObject({
      approvedAt: expect.any(Date),
    })
    expect(deps.deliverApprovedMessage).toHaveBeenCalledWith({
      requestId: RequestId("req-1"),
      quoteId: QuoteId("quote-1"),
    })
  })

  it("addInternalNote: records the note on the Quote", async () => {
    const { deps, updatedQuotes } = makeDeps()

    const result = await handleReviewAction(
      {
        kind: "addInternalNote",
        actor: ADMIN_ID,
        requestId: RequestId("req-1"),
        quoteId: QuoteId("quote-1"),
        reviewThread,
        note: "Greenlit on the call",
      },
      deps,
    )

    expect(result.status).toBe("InternalReview")
    expect(updatedQuotes).toHaveLength(1)
    expect(updatedQuotes[0]?.updates).toMatchObject({
      internalNote: "Greenlit on the call",
    })
  })

  it("addInternalNote: no-ops when the note is unchanged", async () => {
    const { deps, updatedQuotes } = makeDeps("InternalReview", {
      internalNote: "Already noted",
    })

    const result = await handleReviewAction(
      {
        kind: "addInternalNote",
        actor: ADMIN_ID,
        requestId: RequestId("req-1"),
        quoteId: QuoteId("quote-1"),
        reviewThread,
        note: "Already noted",
      },
      deps,
    )

    expect(result.status).toBe("InternalReview")
    expect(updatedQuotes).toHaveLength(0)
  })

  it("addInternalNote: clears an existing note when an empty note is submitted", async () => {
    const { deps, updatedQuotes } = makeDeps("InternalReview", {
      internalNote: "Old note",
    })

    const result = await handleReviewAction(
      {
        kind: "addInternalNote",
        actor: ADMIN_ID,
        requestId: RequestId("req-1"),
        quoteId: QuoteId("quote-1"),
        reviewThread,
        note: "   ",
      },
      deps,
    )

    expect(result.status).toBe("InternalReview")
    expect(updatedQuotes).toHaveLength(1)
    expect(updatedQuotes[0]?.updates).toMatchObject({
      internalNote: null,
    })
  })

  it("addInternalNote: a stale click on an already-sent Request is a safe no-op", async () => {
    const { deps, requests, updatedQuotes } = makeDeps("SentToClient")

    await expect(
      handleReviewAction(
        {
          kind: "addInternalNote",
          actor: ADMIN_ID,
          requestId: RequestId("req-1"),
          quoteId: QuoteId("quote-1"),
          reviewThread,
          note: "Approved again",
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(StaleReviewActionError)

    expect(updatedQuotes).toHaveLength(0)
    expect(requests[0]?.status).toBe("SentToClient")
  })

  it("requestEdits: regenerates Quote, warms/republishes the review message, and returns to InternalReview", async () => {
    const { deps, requests, updatedQuotes } = makeDeps()

    const result = await handleReviewAction(
      {
        kind: "requestEdits",
        actor: ADMIN_ID,
        requestId: RequestId("req-1"),
        quoteId: QuoteId("quote-1"),
        reviewThread,
        instructions: "Increase scope",
      },
      deps,
    )

    expect(result.status).toBe("InternalReview")
    expect(requests[0]?.status).toBe("InternalReview")
    expect(updatedQuotes).toHaveLength(1)
    expect(updatedQuotes[0]?.updates).toMatchObject({
      scope: "Updated scope",
      timeline: "3 weeks",
      price: "$25k",
      tiers: [
        {
          name: "Comprehensive",
          price: "$25k",
          timeline: "3 weeks",
        },
      ],
      assumptions: ["Updated assumption"],
      uncertainty: ["Updated uncertainty"],
    })
    expect(deps.publishReview).toHaveBeenCalledWith({
      requestId: RequestId("req-1"),
      brief: expect.objectContaining({ requestId: RequestId("req-1") }),
      corpus: expect.objectContaining({ services: [], pastQuotes: [] }),
    })
  })

  it("requestEdits: rejects empty instructions", async () => {
    const { deps } = makeDeps()

    await expect(
      handleReviewAction(
        {
          kind: "requestEdits",
          actor: ADMIN_ID,
          requestId: RequestId("req-1"),
          quoteId: QuoteId("quote-1"),
          reviewThread,
          instructions: "",
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it("sendBack: moves Request to NeedsClientInfo", async () => {
    const { deps, requests } = makeDeps()

    const result = await handleReviewAction(
      { kind: "sendBack", actor: ADMIN_ID, requestId: RequestId("req-1"), reviewThread },
      deps,
    )

    expect(result.status).toBe("NeedsClientInfo")
    expect(requests[0]?.status).toBe("NeedsClientInfo")
  })

  it("approve: a stale click on an already-sent Request is a safe no-op", async () => {
    const { deps, requests, updatedQuotes } = makeDeps("SentToClient")

    await expect(
      handleReviewAction(
        {
          kind: "approve",
          actor: ADMIN_ID,
          requestId: RequestId("req-1"),
          quoteId: QuoteId("quote-1"),
          reviewThread,
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(StaleReviewActionError)

    // No re-delivery and no further status change on the stale click.
    expect(deps.deliverApprovedMessage).not.toHaveBeenCalled()
    expect(updatedQuotes).toHaveLength(0)
    expect(requests[0]?.status).toBe("SentToClient")
  })

  it("sendBack: is rejected once the Request has left review", async () => {
    const { deps, requests } = makeDeps("ApprovedNextStep")

    await expect(
      handleReviewAction(
        { kind: "sendBack", actor: ADMIN_ID, requestId: RequestId("req-1"), reviewThread },
        deps,
      ),
    ).rejects.toBeInstanceOf(StaleReviewActionError)
    expect(requests[0]?.status).toBe("ApprovedNextStep")
  })

  it("requestEdits: is rejected once the Request has left review", async () => {
    const { deps, requests, updatedQuotes } = makeDeps("SentToClient")

    await expect(
      handleReviewAction(
        {
          kind: "requestEdits",
          actor: ADMIN_ID,
          requestId: RequestId("req-1"),
          quoteId: QuoteId("quote-1"),
          reviewThread,
          instructions: "Increase scope",
        },
        deps,
      ),
    ).rejects.toBeInstanceOf(StaleReviewActionError)

    expect(deps.draftQuote).not.toHaveBeenCalled()
    expect(deps.updateQuote).not.toHaveBeenCalled()
    expect(deps.publishReview).not.toHaveBeenCalled()
    expect(updatedQuotes).toHaveLength(0)
    expect(requests[0]?.status).toBe("SentToClient")
  })
})
