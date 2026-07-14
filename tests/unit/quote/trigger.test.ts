import { describe, expect, it, vi } from "vitest"
import type { TransitionInput } from "../../../src/lifecycle/manager"
import { type QuoteTriggerDeps, runQuoteDrafting } from "../../../src/quote/trigger"
import type { Vendor } from "../../../src/shared/types"
import { BriefId, QuoteId, RequestId, VendorId } from "../../../src/shared/types"

function makeBrief() {
  return {
    id: BriefId("brief-1"),
    requestId: RequestId("req-1"),
    goal: "Build a brand strategy",
    serviceCategory: "brand strategy",
    deliverables: "Positioning framework and messaging",
    deadline: "End of quarter",
    budgetSignal: "$20k–$30k",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeVendor(overrides: Partial<Vendor> = {}): Vendor {
  return {
    id: VendorId("vendor-1"),
    name: "Propaganda",
    active: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

function makeDeps(): QuoteTriggerDeps {
  return {
    transition: vi.fn().mockResolvedValue(undefined),
    ensureHouseVendor: vi.fn().mockResolvedValue(makeVendor()),
    runQuoteDraft: vi.fn().mockResolvedValue({
      vendorId: VendorId("vendor-1"),
      scope: "Brand strategy sprint.",
      timeline: "2 weeks",
      price: "$22k",
      tiers: [
        {
          name: "Comprehensive",
          summary: "Everything included",
          deliverables: ["Full sprint"],
          price: "$22k",
          timeline: "2 weeks",
        },
      ],
      assumptions: ["Client provides assets."],
      uncertainty: ["Stakeholder availability."],
    }),
    saveQuote: vi.fn().mockResolvedValue(QuoteId("quote-1")),
    publishReview: vi.fn().mockResolvedValue({
      channelId: "C-REVIEW",
      threadId: "1234.5678",
      messageId: "1234.5678",
    }),
  }
}

describe("runQuoteDrafting", () => {
  it("transitions through DraftingQuote, drafts, saves, and moves to InternalReview", async () => {
    const deps = makeDeps()
    const requestId = RequestId("req-1")

    const quoteIds = await runQuoteDrafting(requestId, makeBrief(), deps)

    expect(quoteIds).toEqual([QuoteId("quote-1")])
    expect(deps.transition).toHaveBeenCalledTimes(2)

    const firstTransition = vi.mocked(deps.transition).mock.calls[0]?.[0] as TransitionInput
    expect(firstTransition.from).toBe("BriefConfirmed")
    expect(firstTransition.to).toBe("DraftingQuote")

    const secondTransition = vi.mocked(deps.transition).mock.calls[1]?.[0] as TransitionInput
    expect(secondTransition.from).toBe("DraftingQuote")
    expect(secondTransition.to).toBe("InternalReview")

    expect(deps.saveQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId,
        vendorId: VendorId("vendor-1"),
        scope: "Brand strategy sprint.",
        timeline: "2 weeks",
        price: "$22k",
        tiers: [expect.objectContaining({ name: "Comprehensive", price: "$22k" })],
        assumptions: ["Client provides assets."],
        uncertainty: ["Stakeholder availability."],
      }),
    )
  })

  it("runs quote drafting with the request id and the house vendor id", async () => {
    const deps = makeDeps()
    const requestId = RequestId("req-1")

    await runQuoteDrafting(requestId, makeBrief(), deps)

    expect(deps.runQuoteDraft).toHaveBeenCalledWith(requestId, VendorId("vendor-1"))
  })
})
