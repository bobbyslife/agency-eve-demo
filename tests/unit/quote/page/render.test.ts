import { describe, expect, it } from "vitest"
import { renderQuotePage } from "../../../../src/quote/page/render"
import type { Quote } from "../../../../src/shared/types"
import { QuoteId, RequestId, VendorId } from "../../../../src/shared/types"

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QuoteId("quote-1"),
    requestId: RequestId("req-1"),
    vendorId: VendorId("vendor-1"),
    scope: "Brand strategy sprint",
    timeline: "2 weeks",
    price: "$22k",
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
    assumptions: ["Client provides assets"],
    uncertainty: ["Stakeholder availability"],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

describe("renderQuotePage", () => {
  it("renders a self-contained HTML document with every tier", () => {
    const html = renderQuotePage({ quote: makeQuote(), clientName: "Acme Co" })

    expect(html.startsWith("<!DOCTYPE html>")).toBe(true)
    expect(html).toContain("Acme Co")
    expect(html).toContain("Comprehensive")
    expect(html).toContain("$30k")
    expect(html).toContain("Essential")
    expect(html).toContain("$12k")
    expect(html).toContain("Brand strategy sprint")
  })

  it("never leaks internal assumptions or uncertainty to the client", () => {
    const html = renderQuotePage({ quote: makeQuote() })
    expect(html).not.toContain("Client provides assets")
    expect(html).not.toContain("Stakeholder availability")
  })

  it("links the CTA to the booking URL when one is provided", () => {
    const html = renderQuotePage({
      quote: makeQuote(),
      bookingUrl: "https://cal.com/bobby/intro",
    })
    expect(html).toContain("https://cal.com/bobby/intro")
    expect(html).toContain("Book a call")
  })

  it("falls back to in-thread copy when there is no booking URL", () => {
    const html = renderQuotePage({ quote: makeQuote() })
    expect(html).not.toContain("cal.com")
    expect(html).toContain("Slack thread")
  })

  it("escapes HTML in quote content so the public page can't be injected", () => {
    const html = renderQuotePage({
      quote: makeQuote({ scope: '<img src=x onerror="alert(1)">' }),
    })
    expect(html).not.toContain("<img src=x")
    expect(html).toContain("&lt;img src=x")
  })

  it("includes Open Graph and Twitter unfurl tags pointing at the OG image", () => {
    const html = renderQuotePage({ quote: makeQuote(), clientName: "Acme Co" })
    expect(html).toContain('property="og:image"')
    expect(html).toContain('name="twitter:card" content="summary_large_image"')
    expect(html).toContain("/q/quote-1/og.png")
  })

  it("synthesizes a single option from scope/price when no tiers exist", () => {
    const html = renderQuotePage({ quote: makeQuote({ tiers: [] }) })
    expect(html).toContain("Proposed scope")
    expect(html).toContain("$22k")
  })
})
