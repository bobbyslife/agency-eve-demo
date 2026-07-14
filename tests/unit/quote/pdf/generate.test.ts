import { describe, expect, it, vi } from "vitest"
import { generateQuotePdf } from "../../../../src/quote/pdf/generate"
import type { Quote, Vendor } from "../../../../src/shared/types"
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
    assumptions: ["Client provides assets"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

const makeVendor = (overrides: Partial<Vendor> = {}): Vendor => ({
  id: VendorId("vendor-1"),
  name: "Acme Studio",
  active: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  ...overrides,
})

describe("generateQuotePdf", () => {
  it("generates HTML from quote data and renders it to PDF via the sandbox", async () => {
    const deps = {
      generateQuoteHtml: vi
        .fn()
        .mockResolvedValue("<!DOCTYPE html><html><body>Quote</body></html>"),
      renderHtmlToPdf: vi.fn().mockResolvedValue(Buffer.from("pdf-bytes")),
      findVendorById: vi.fn().mockResolvedValue(makeVendor()),
      readServicesCatalog: vi.fn().mockResolvedValue("# Services"),
    }

    const result = await generateQuotePdf({ quote: makeQuote(), vendorName: "" }, deps)

    expect(result).toEqual(Buffer.from("pdf-bytes"))
    expect(deps.findVendorById).toHaveBeenCalledWith(VendorId("vendor-1"))
    expect(deps.readServicesCatalog).toHaveBeenCalled()
    expect(deps.generateQuoteHtml).toHaveBeenCalledWith({
      quote: makeQuote(),
      vendorName: "Acme Studio",
      servicesCatalog: "# Services",
    })
    expect(deps.renderHtmlToPdf).toHaveBeenCalledWith({
      html: "<!DOCTYPE html><html><body>Quote</body></html>",
      quoteId: QuoteId("quote-1"),
    })
  })

  it("falls back to the provided vendorName when vendor lookup returns undefined", async () => {
    const deps = {
      generateQuoteHtml: vi.fn().mockResolvedValue("<html><body>Quote</body></html>"),
      renderHtmlToPdf: vi.fn().mockResolvedValue(Buffer.from("pdf-bytes")),
      findVendorById: vi.fn().mockResolvedValue(undefined),
      readServicesCatalog: vi.fn().mockResolvedValue(""),
    }

    await generateQuotePdf({ quote: makeQuote(), vendorName: "Fallback Vendor" }, deps)

    expect(deps.generateQuoteHtml).toHaveBeenCalledWith(
      expect.objectContaining({ vendorName: "Fallback Vendor" }),
    )
  })
})
