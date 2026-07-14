import { describe, expect, it, vi } from "vitest"
import type { ReviewPublisherDeps } from "../../../src/review/publisher"
import { publishReview } from "../../../src/review/publisher"
import { NotFoundError } from "../../../src/shared/errors"
import type { Brief, Quote } from "../../../src/shared/types"
import { BriefId, QuoteId, RequestId, VendorId } from "../../../src/shared/types"
import type { ReviewThreadRef } from "../../../src/slack/propaganda-messenger"

function makeBrief(): Brief {
  return {
    id: BriefId("brief-1"),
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

function makeQuote(): Quote {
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
  }
}

function makeDeps(): ReviewPublisherDeps {
  return {
    getQuotesForRequest: vi.fn().mockResolvedValue([makeQuote()]),
    retrieveCorpus: vi.fn().mockResolvedValue({ services: [], pastQuotes: [] }),
    resolveClientName: vi.fn().mockResolvedValue("Acme Co"),
    resolveRequester: vi.fn().mockResolvedValue("Jane Doe"),
    sendReviewMessage: vi.fn().mockResolvedValue({
      channelId: "C-REVIEW",
      threadId: "1234.5678",
      messageId: "1234.5678",
    } satisfies ReviewThreadRef),
    saveReviewThread: vi.fn().mockResolvedValue(undefined),
    warmQuotePage: vi.fn().mockResolvedValue(undefined),
    logActivity: vi.fn().mockResolvedValue(undefined),
  }
}

describe("publishReview", () => {
  it("throws NotFoundError when there is no Quote for the Request", async () => {
    const deps = makeDeps()
    vi.mocked(deps.getQuotesForRequest).mockResolvedValue([])

    await expect(
      publishReview({ requestId: RequestId("req-1"), brief: makeBrief() }, deps),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it("sends a review message and persists the thread mapping", async () => {
    const deps = makeDeps()

    const result = await publishReview({ requestId: RequestId("req-1"), brief: makeBrief() }, deps)

    expect(result.channelId).toBe("C-REVIEW")
    expect(result.threadId).toBe("1234.5678")
    expect(deps.sendReviewMessage).toHaveBeenCalledTimes(1)
    expect(deps.saveReviewThread).toHaveBeenCalledWith(RequestId("req-1"), {
      channelId: "C-REVIEW",
      threadId: "1234.5678",
      messageId: "1234.5678",
    })
  })

  it("retrieves corpus for the Brief to build the Past Quotes summary", async () => {
    const deps = makeDeps()
    const brief = makeBrief()

    await publishReview({ requestId: RequestId("req-1"), brief }, deps)

    expect(deps.retrieveCorpus).toHaveBeenCalledWith(brief)
  })

  it("hosts the client-facing quote page BEFORE posting the review message", async () => {
    const calls: string[] = []
    const deps = makeDeps()
    vi.mocked(deps.warmQuotePage).mockImplementation(async () => {
      calls.push("warm")
    })
    vi.mocked(deps.sendReviewMessage).mockImplementation(async () => {
      calls.push("send")
      return { channelId: "C-REVIEW", threadId: "1234.5678", messageId: "1234.5678" }
    })

    await publishReview({ requestId: RequestId("req-1"), brief: makeBrief() }, deps)

    expect(deps.warmQuotePage).toHaveBeenCalledWith(makeQuote())
    // The link is in the review message, so the page must be ready before it posts.
    expect(calls).toEqual(["warm", "send"])
  })
})
