import { describe, expect, it, vi } from "vitest"
import { type EnsureQuotePdfDeps, ensureQuotePdfBuffer } from "../../../../src/quote/pdf/ensure"
import { type Quote, QuoteId, RequestId, VendorId } from "../../../../src/shared/types"

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QuoteId("quote-1"),
    requestId: RequestId("req-1"),
    vendorId: VendorId("vendor-1"),
    scope: "scope",
    timeline: "2 weeks",
    price: "$10k",
    tiers: [],
    assumptions: [],
    createdAt: new Date("2026-06-01T00:00:00Z"),
    updatedAt: new Date("2026-06-01T00:00:00Z"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<EnsureQuotePdfDeps> = {}): EnsureQuotePdfDeps {
  return {
    fetchStoredPdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-stored")),
    generateQuotePdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-fresh")),
    uploadQuotePdf: vi.fn().mockResolvedValue({ url: "https://blob/quote-1.pdf" }),
    updateQuote: vi.fn().mockResolvedValue(undefined),
    logActivity: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("ensureQuotePdfBuffer", () => {
  it("reuses the stored PDF without regenerating when the URL resolves", async () => {
    const generateQuotePdf = vi.fn()
    const uploadQuotePdf = vi.fn()
    const deps = makeDeps({
      fetchStoredPdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-stored")),
      generateQuotePdf,
      uploadQuotePdf,
    })

    const buffer = await ensureQuotePdfBuffer(
      makeQuote({ pdfUrl: "https://blob/quote-1.pdf" }),
      deps,
    )

    expect(buffer.toString()).toBe("%PDF-stored")
    expect(generateQuotePdf).not.toHaveBeenCalled()
    expect(uploadQuotePdf).not.toHaveBeenCalled()
  })

  it("regenerates and re-persists when there is no stored URL", async () => {
    const generateQuotePdf = vi.fn().mockResolvedValue(Buffer.from("%PDF-fresh"))
    const uploadQuotePdf = vi.fn().mockResolvedValue({ url: "https://blob/new.pdf" })
    const updateQuote = vi.fn().mockResolvedValue(undefined)
    const fetchStoredPdf = vi.fn()
    const deps = makeDeps({ generateQuotePdf, uploadQuotePdf, updateQuote, fetchStoredPdf })

    const buffer = await ensureQuotePdfBuffer(makeQuote({}), deps)

    expect(fetchStoredPdf).not.toHaveBeenCalled()
    expect(buffer.toString()).toBe("%PDF-fresh")
    expect(uploadQuotePdf).toHaveBeenCalledWith({
      quoteId: "quote-1",
      pdfBuffer: expect.any(Buffer),
    })
    expect(updateQuote).toHaveBeenCalledWith(expect.any(String), "quote-1", {
      pdfUrl: "https://blob/new.pdf",
    })
  })

  it("regenerates when the stored URL no longer resolves", async () => {
    const generateQuotePdf = vi.fn().mockResolvedValue(Buffer.from("%PDF-fresh"))
    const deps = makeDeps({
      // 404/expired blob → null forces a regenerate.
      fetchStoredPdf: vi.fn().mockResolvedValue(null),
      generateQuotePdf,
    })

    const buffer = await ensureQuotePdfBuffer(makeQuote({ pdfUrl: "https://blob/gone.pdf" }), deps)

    expect(buffer.toString()).toBe("%PDF-fresh")
    expect(generateQuotePdf).toHaveBeenCalledTimes(1)
  })

  it("still returns the freshly rendered buffer when re-persisting fails", async () => {
    const logActivity = vi.fn().mockResolvedValue(undefined)
    const deps = makeDeps({
      fetchStoredPdf: vi.fn().mockResolvedValue(null),
      generateQuotePdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-fresh")),
      uploadQuotePdf: vi.fn().mockRejectedValue(new Error("blob down")),
      logActivity,
    })

    const buffer = await ensureQuotePdfBuffer(makeQuote({ pdfUrl: "https://blob/gone.pdf" }), deps)

    expect(buffer.toString()).toBe("%PDF-fresh")
    expect(logActivity).toHaveBeenCalledWith(
      expect.any(String),
      "quote.pdf-store-failed",
      "quote",
      "quote-1",
      expect.objectContaining({ error: expect.stringContaining("blob down") }),
    )
  })
})
