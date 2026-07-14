import { describe, expect, it, vi } from "vitest"
import {
  ensureQuotePageHosted,
  type ServeQuotePageDeps,
  serveQuotePage,
  warmQuotePage,
} from "../../../../src/quote/page/serve"
import { NotFoundError } from "../../../../src/shared/errors"
import type { Quote } from "../../../../src/shared/types"
import { QuoteId, RequestId, VendorId } from "../../../../src/shared/types"

const QUOTE_ID = QuoteId("quote-1")

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QUOTE_ID,
    requestId: RequestId("req-1"),
    vendorId: VendorId("vendor-1"),
    scope: "Brand strategy sprint",
    timeline: "2 weeks",
    price: "$22k",
    tiers: [],
    assumptions: ["secret assumption"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<ServeQuotePageDeps> = {}): ServeQuotePageDeps {
  return {
    getQuoteById: vi.fn().mockResolvedValue(makeQuote()),
    resolveClientName: vi.fn().mockResolvedValue("Acme Co"),
    findQuotePageBlobUrl: vi.fn().mockResolvedValue(null),
    fetchHostedHtml: vi.fn().mockResolvedValue(null),
    generateQuotePageHtml: vi
      .fn()
      .mockResolvedValue("<!DOCTYPE html><html><body>page</body></html>"),
    putQuotePageBlob: vi.fn().mockResolvedValue("https://blob.test/quotes/quote-1/123.html"),
    logActivity: vi.fn().mockResolvedValue(undefined),
    bookingUrl: "https://cal.com/bobby",
    ...overrides,
  }
}

describe("serveQuotePage", () => {
  it("serves the hosted page's HTML inline (no redirect, no regenerate) when cached", async () => {
    const deps = makeDeps({
      findQuotePageBlobUrl: vi.fn().mockResolvedValue("https://blob.test/cached.html"),
      fetchHostedHtml: vi.fn().mockResolvedValue("<!DOCTYPE html><html>hosted</html>"),
    })

    const result = await serveQuotePage(QUOTE_ID, deps)

    expect(result.status).toBe(200)
    expect(result.html).toBe("<!DOCTYPE html><html>hosted</html>")
    expect(result.warm).toBeUndefined()
    expect(deps.fetchHostedHtml).toHaveBeenCalledWith("https://blob.test/cached.html")
    expect(deps.generateQuotePageHtml).not.toHaveBeenCalled()
  })

  it("serves the template immediately on a cold miss and never blocks on the LLM", async () => {
    const deps = makeDeps()

    const result = await serveQuotePage(QUOTE_ID, deps)

    // The request path must never call the (slow) generator — that happens in the
    // background via the returned `warm` flag.
    expect(deps.generateQuotePageHtml).not.toHaveBeenCalled()
    expect(deps.putQuotePageBlob).not.toHaveBeenCalled()
    expect(result.status).toBe(200)
    expect(result.html).toContain("Brand strategy sprint")
    expect(result.warm).toEqual(makeQuote())
  })

  it("falls back to the template when the cached blob no longer resolves", async () => {
    const deps = makeDeps({
      findQuotePageBlobUrl: vi.fn().mockResolvedValue("https://blob.test/gone.html"),
      fetchHostedHtml: vi.fn().mockResolvedValue(null),
    })

    const result = await serveQuotePage(QUOTE_ID, deps)

    expect(result.status).toBe(200)
    expect(result.html).toContain("Brand strategy sprint")
    expect(result.warm).toEqual(makeQuote())
  })

  it("serves the template (not the blank page) when the hosted blob is truncated", async () => {
    const deps = makeDeps({
      findQuotePageBlobUrl: vi.fn().mockResolvedValue("https://blob.test/broken.html"),
      // Truncated hosted page — opens correctly but is cut off mid-<style>.
      fetchHostedHtml: vi.fn().mockResolvedValue("<!DOCTYPE html><html><head><style>.a{"),
    })

    const result = await serveQuotePage(QUOTE_ID, deps)

    expect(result.status).toBe(200)
    expect(result.html).toContain("Brand strategy sprint")
    // Flags a background warm so the broken blob gets regenerated + overwritten.
    expect(result.warm).toEqual(makeQuote())
  })

  it("returns a 404 page when the quote does not exist", async () => {
    const deps = makeDeps({
      getQuoteById: vi.fn().mockRejectedValue(new NotFoundError("Quote", "quote-1")),
    })

    const result = await serveQuotePage(QUOTE_ID, deps)

    expect(result.status).toBe(404)
    expect(result.html).toContain("couldn't find that quote")
  })

  it("never leaks internal notes in the cold-miss template", async () => {
    const result = await serveQuotePage(QUOTE_ID, makeDeps())
    expect(result.html).not.toContain("secret assumption")
  })
})

describe("ensureQuotePageHosted", () => {
  it("reuses an already-hosted page without regenerating when it is complete", async () => {
    const deps = makeDeps({
      findQuotePageBlobUrl: vi.fn().mockResolvedValue("https://blob.test/cached.html"),
      fetchHostedHtml: vi.fn().mockResolvedValue("<!DOCTYPE html><html><body>ok</body></html>"),
    })

    const url = await ensureQuotePageHosted(makeQuote(), deps)

    expect(url).toBe("https://blob.test/cached.html")
    expect(deps.generateQuotePageHtml).not.toHaveBeenCalled()
  })

  it("regenerates and overwrites when the hosted page is truncated (heals the white-screen bug)", async () => {
    const deps = makeDeps({
      findQuotePageBlobUrl: vi.fn().mockResolvedValue("https://blob.test/broken.html"),
      // A previously-hosted truncated page: opens correctly but is cut off.
      fetchHostedHtml: vi.fn().mockResolvedValue("<!DOCTYPE html><html><head><style>.a{"),
    })

    const url = await ensureQuotePageHosted(makeQuote(), deps)

    expect(deps.generateQuotePageHtml).toHaveBeenCalledTimes(1)
    expect(deps.putQuotePageBlob).toHaveBeenCalledTimes(1)
    expect(url).toBe("https://blob.test/quotes/quote-1/123.html")
  })

  it("generates and uploads the page when missing, returning its URL", async () => {
    const deps = makeDeps()

    const url = await ensureQuotePageHosted(makeQuote(), deps)

    expect(deps.generateQuotePageHtml).toHaveBeenCalledTimes(1)
    expect(deps.putQuotePageBlob).toHaveBeenCalledWith(
      expect.stringContaining("quotes/quote-1/"),
      "<!DOCTYPE html><html><body>page</body></html>",
    )
    expect(url).toBe("https://blob.test/quotes/quote-1/123.html")
  })

  it("throws when generation fails (so callers can abort before sharing the link)", async () => {
    const deps = makeDeps({
      generateQuotePageHtml: vi.fn().mockRejectedValue(new Error("LLM down")),
    })

    await expect(ensureQuotePageHosted(makeQuote(), deps)).rejects.toThrow("LLM down")
  })
})

describe("warmQuotePage", () => {
  it("generates and uploads the page when missing", async () => {
    const deps = makeDeps()

    await warmQuotePage(makeQuote(), deps)

    expect(deps.generateQuotePageHtml).toHaveBeenCalledTimes(1)
    expect(deps.putQuotePageBlob).toHaveBeenCalledTimes(1)
  })

  it("swallows failures into the audit log (best-effort)", async () => {
    const deps = makeDeps({
      generateQuotePageHtml: vi.fn().mockRejectedValue(new Error("boom")),
    })

    await expect(warmQuotePage(makeQuote(), deps)).resolves.toBeUndefined()
    expect(deps.logActivity).toHaveBeenCalledWith(
      "system:quote-page",
      "quote.page-warm-failed",
      "quote",
      "quote-1",
      expect.objectContaining({ error: expect.stringContaining("boom") }),
    )
  })
})
