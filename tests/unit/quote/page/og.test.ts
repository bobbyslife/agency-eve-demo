import { describe, expect, it } from "vitest"
import {
  buildQuoteOgElement,
  quoteOgHeading,
  quoteOgPriceLine,
} from "../../../../src/quote/page/og"
import type { Quote, QuoteTier } from "../../../../src/shared/types"
import { QuoteId, RequestId, VendorId } from "../../../../src/shared/types"

function makeQuote(tiers: QuoteTier[], overrides: Partial<Quote> = {}): Quote {
  return {
    id: QuoteId("quote-1"),
    requestId: RequestId("req-1"),
    vendorId: VendorId("vendor-1"),
    scope: "Brand strategy sprint",
    timeline: "2 weeks",
    price: "$22,000",
    tiers,
    assumptions: ["secret assumption"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

const tier = (name: string, price: string): QuoteTier => ({
  name,
  summary: "s",
  deliverables: ["d"],
  price,
  timeline: "1 week",
})

describe("quoteOgPriceLine", () => {
  it("shows the low–high range across tiers (ordered high → low)", () => {
    const quote = makeQuote([tier("Comprehensive", "$48,000"), tier("Essential", "$16,000")])
    expect(quoteOgPriceLine(quote)).toBe("$16,000 – $48,000")
  })

  it("shows a single price when tiers share it", () => {
    const quote = makeQuote([tier("Only", "$20,000")])
    expect(quoteOgPriceLine(quote)).toBe("$20,000")
  })

  it("falls back to the quote price when there are no tiers", () => {
    expect(quoteOgPriceLine(makeQuote([]))).toBe("$22,000")
  })
})

describe("quoteOgHeading", () => {
  it("uses the client name when present", () => {
    expect(quoteOgHeading("Acme Co")).toBe("Acme Co")
  })
  it("falls back to a generic heading", () => {
    expect(quoteOgHeading(undefined)).toBe("Your proposal")
  })
})

describe("buildQuoteOgElement", () => {
  it("renders the wordmark, client, and price; never internal notes", () => {
    const quote = makeQuote([tier("Comprehensive", "$48,000"), tier("Essential", "$16,000")])
    const json = JSON.stringify(buildQuoteOgElement(quote, "Acme Co"))
    expect(json).toContain("Propaganda")
    expect(json).toContain("PROPOSAL")
    expect(json).toContain("Acme Co")
    expect(json).toContain("$16,000 – $48,000")
    expect(json).not.toContain("secret assumption")
  })
})
