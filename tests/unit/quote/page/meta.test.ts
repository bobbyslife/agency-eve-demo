import { describe, expect, it } from "vitest"
import { buildQuotePageMeta, renderQuotePageMetaTags } from "../../../../src/quote/page/meta"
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
    tiers: [],
    assumptions: ["secret"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

describe("buildQuotePageMeta", () => {
  it("names the client in the title and points OG at the page + og image", () => {
    const meta = buildQuotePageMeta(makeQuote(), "Acme Co")
    expect(meta.title).toBe("Proposal for Acme Co — Propaganda")
    expect(meta.pageUrl).toContain("/q/quote-1")
    expect(meta.ogImageUrl).toContain("/q/quote-1/og.png")
    expect(meta.description).toContain("Acme Co")
    // Internal fields never leak into the unfurl description.
    expect(meta.description).not.toContain("secret")
  })

  it("falls back to a generic title with no client name", () => {
    const meta = buildQuotePageMeta(makeQuote())
    expect(meta.title).toBe("Your proposal from Propaganda")
  })
})

describe("renderQuotePageMetaTags", () => {
  it("emits Open Graph and Twitter Card tags with the image", () => {
    const tags = renderQuotePageMetaTags(buildQuotePageMeta(makeQuote(), "Acme Co"))
    expect(tags).toContain('property="og:title"')
    expect(tags).toContain('property="og:image"')
    expect(tags).toContain('property="og:image:width" content="1200"')
    expect(tags).toContain('name="twitter:card" content="summary_large_image"')
    expect(tags).toContain('name="twitter:image"')
    expect(tags).toContain("/q/quote-1/og.png")
  })

  it("escapes quotes/markup in the title and description", () => {
    const tags = renderQuotePageMetaTags(
      buildQuotePageMeta(makeQuote({ scope: '<b>"x"</b>' }), 'A "B" <i>'),
    )
    expect(tags).not.toContain('<b>"x"</b>')
    expect(tags).toContain("&quot;")
    expect(tags).toContain("&lt;")
  })
})
