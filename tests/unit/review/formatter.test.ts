import { describe, expect, it } from "vitest"
import { formatReviewBlocks } from "../../../src/review/formatter"
import type { Brief, Quote } from "../../../src/shared/types"
import { BriefId, QuoteId, RequestId, VendorId } from "../../../src/shared/types"
import {
  buildApproveModal,
  buildInternalNoteModal,
  type ReviewModalContext,
} from "../../../src/slack/review-modal"

function makeBrief(): Brief {
  return {
    id: BriefId("brief-1"),
    requestId: RequestId("req-1"),
    goal: "Build a brand strategy",
    serviceCategory: "brand strategy",
    deliverables: "Positioning framework and messaging",
    deadline: "End of quarter",
    budgetSignal: "$20k–$30k",
    references: ["https://example.com/brand"],
    constraints: ["Must start in January"],
    confirmedAt: new Date("2026-01-01"),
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
    uncertainty: ["Stakeholder availability"],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

describe("formatReviewBlocks", () => {
  it("includes the Brief, Quote, assumptions, and action buttons", () => {
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [makeQuote()],
      corpus: {
        services: [],
        pastQuotes: [
          {
            id: "pq-1" as never,
            scopeSummary: "Past brand strategy",
            finalPrice: "$22k",
            timeline: "2 weeks",
            tags: ["b2b"],
            createdAt: new Date(),
            updatedAt: new Date(),
            relevanceScore: 0.8,
          },
        ],
      },
    })

    const text = JSON.stringify(blocks)
    expect(text).toContain("Review Quote")
    expect(text).toContain("Acme Co")
    expect(text).toContain("Jane Doe")
    expect(text).toContain("Build a brand strategy")
    expect(text).toContain("Past brand strategy")
    expect(text).toContain("$22k")
    expect(text).toContain("Client provides assets")
    expect(text).toContain("Stakeholder availability")
    expect(text).toContain("approve")
    expect(text).toContain("request_edits")
    expect(text).toContain("send_back")
  })

  it("links each quote to its public page for admin preview", () => {
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [makeQuote()],
      corpus: { services: [], pastQuotes: [] },
    })

    const text = JSON.stringify(blocks)
    expect(text).toContain("view_quote_page")
    expect(text).toContain("/q/quote-1")
    expect(text).toContain("View quote page")
  })

  it("renders client-facing tiers as a compact price summary, hiding scope detail", () => {
    const quote = {
      ...makeQuote(),
      tiers: [
        {
          name: "Comprehensive",
          summary: "Everything included",
          deliverables: ["Full sprint", "Workshops"],
          price: "$30k",
          timeline: "3 weeks",
        },
        {
          name: "Essential",
          summary: "Lean version",
          deliverables: ["Core deliverable"],
          price: "$12k",
          timeline: "1 week",
        },
      ],
    }

    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [quote],
      corpus: { services: [], pastQuotes: [] },
    })

    const text = JSON.stringify(blocks)
    // Tier prices are summarised inline for triage...
    expect(text).toContain("Comprehensive")
    expect(text).toContain("$30k")
    expect(text).toContain("Essential")
    expect(text).toContain("$12k")
    // ...assumptions/uncertainty are flagged internal-only...
    expect(text).toContain("internal")
    // ...and the per-tier deliverables stay in the PDF, not the Slack message.
    expect(text).not.toContain("Workshops")
  })

  it("keeps text inputs out of the posted message (they live in modals)", () => {
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [makeQuote()],
      corpus: { services: [], pastQuotes: [] },
    })

    const inputBlock = blocks.find((b) => b.type === "input")
    expect(inputBlock).toBeUndefined()
    expect(JSON.stringify(blocks)).toContain("open a dialog")
  })

  it("builds the Approve modal as a confirmation dialog with no input", () => {
    const ctx: ReviewModalContext = {
      requestId: "req-1",
      quoteId: "quote-1",
      channelId: "C-REVIEW",
      threadId: "1.2",
      messageId: "1.2",
      actor: "U-ADMIN",
    }

    const view = buildApproveModal(ctx, "Acme Co")
    const json = JSON.stringify(view)
    expect(json).toContain("Acme Co")
    expect(json).toContain("standard next-step message")
    expect(view.blocks).toHaveLength(1)
    expect(view.blocks[0]?.type).toBe("section")
  })

  it("builds the Internal note modal", () => {
    const ctx: ReviewModalContext = {
      requestId: "req-1",
      quoteId: "quote-1",
      channelId: "C-REVIEW",
      threadId: "1.2",
      messageId: "1.2",
      actor: "U-ADMIN",
    }

    const view = buildInternalNoteModal(ctx, "Existing note")
    const json = JSON.stringify(view)
    expect(json).toContain("Edit internal note")
    expect(json).toContain("Existing note")
    expect(json).toContain("internal_note")
  })

  it("includes an Internal note button on each quote", () => {
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [makeQuote()],
      corpus: { services: [], pastQuotes: [] },
    })

    const text = JSON.stringify(blocks)
    expect(text).toContain("Internal note")
    expect(text).toContain("internal_note")
  })

  it("renders an existing internal note on the quote section", () => {
    const quote = { ...makeQuote(), internalNote: "Greenlit on the call" }

    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [quote],
      corpus: { services: [], pastQuotes: [] },
    })

    const text = JSON.stringify(blocks)
    expect(text).toContain("Greenlit on the call")
    expect(text).toContain("Internal note")
  })

  it("clamps oversized section text to Slack's 3000-char block limit", () => {
    // Assumptions are admin-only but still rendered in the quote block, so a long
    // one is what can push a section past Slack's limit now that scope lives in
    // the attached PDF rather than inline.
    const hugeQuote = { ...makeQuote(), assumptions: ["x".repeat(5000)] }
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [hugeQuote],
      corpus: { services: [], pastQuotes: [] },
    })

    for (const block of blocks) {
      if (block.type === "section" && block.text) {
        expect(block.text.text.length).toBeLessThanOrEqual(3000)
      }
    }
    const quoteBlock = blocks.find((b) => b.type === "section" && b.text?.text.includes("*Quote:"))
    expect(JSON.stringify(quoteBlock)).toContain("truncated")
  })

  it("shows a placeholder when no past quotes are found", () => {
    const blocks = formatReviewBlocks({
      requestId: RequestId("req-1"),
      clientName: "Acme Co",
      requester: "Jane Doe",
      brief: makeBrief(),
      quotes: [makeQuote()],
      corpus: { services: [], pastQuotes: [] },
    })

    const text = JSON.stringify(blocks)
    expect(text).toContain("No relevant Past Quotes found")
  })
})
