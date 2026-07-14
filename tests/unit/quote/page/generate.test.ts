import { describe, expect, it, vi } from "vitest"
import { generateQuotePageHtml, isCompleteHtmlDocument } from "../../../../src/quote/page/generate"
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
        summary: "Everything",
        deliverables: ["Sprint"],
        price: "$30k",
        timeline: "3 weeks",
      },
    ],
    assumptions: ["secret assumption"],
    uncertainty: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

describe("generateQuotePageHtml", () => {
  it("prompts with the brand reference, the quote data, and the booking URL", async () => {
    const generateText = vi
      .fn()
      .mockResolvedValue({ text: "<!DOCTYPE html><html><body>ok</body></html>" })

    await generateQuotePageHtml(
      { quote: makeQuote(), clientName: "Acme Co", bookingUrl: "https://cal.com/bobby" },
      { generateText, servicesCatalog: "CATALOG" },
    )

    const prompt = generateText.mock.calls[0]?.[0]?.prompt as string
    expect(prompt).toContain("Reference proposal page")
    expect(prompt).toContain("Propaganda")
    expect(prompt).toContain("Brand strategy sprint")
    expect(prompt).toContain("Comprehensive")
    expect(prompt).toContain("https://cal.com/bobby")
    // The model is told to embed the social-preview meta tags verbatim.
    expect(prompt).toContain('property="og:image"')
    expect(prompt).toContain("/q/quote-1/og.png")
    // Internal-only fields must never be handed to the page generator.
    expect(prompt).not.toContain("secret assumption")
  })

  it("returns the generated HTML document", async () => {
    const html = "<!DOCTYPE html><html><body>page</body></html>"
    const generateText = vi.fn().mockResolvedValue({ text: `  ${html}  ` })

    const result = await generateQuotePageHtml(
      { quote: makeQuote() },
      { generateText, servicesCatalog: "CATALOG" },
    )

    expect(result).toBe(html)
  })

  it("throws when the model does not return an HTML document", async () => {
    const generateText = vi.fn().mockResolvedValue({ text: "Sure! Here is your page..." })

    await expect(
      generateQuotePageHtml({ quote: makeQuote() }, { generateText, servicesCatalog: "CATALOG" }),
    ).rejects.toThrow("complete HTML document")
  })

  it("throws when the model returns a truncated document (the white-screen bug)", async () => {
    // Starts correctly but is cut off mid-<style> — no closing </html>, no body.
    const truncated = "<!DOCTYPE html><html><head><style>.tier { box-shadow: 0 0 0"
    const generateText = vi.fn().mockResolvedValue({ text: truncated })

    await expect(
      generateQuotePageHtml({ quote: makeQuote() }, { generateText, servicesCatalog: "CATALOG" }),
    ).rejects.toThrow("complete HTML document")
  })

  it("asks the model for a generous output budget so the page isn't truncated", async () => {
    const generateText = vi
      .fn()
      .mockResolvedValue({ text: "<!DOCTYPE html><html><body>ok</body></html>" })

    await generateQuotePageHtml(
      { quote: makeQuote() },
      { generateText, servicesCatalog: "CATALOG" },
    )

    const maxOutputTokens = generateText.mock.calls[0]?.[0]?.maxOutputTokens as number
    expect(maxOutputTokens).toBeGreaterThanOrEqual(16000)
  })
})

describe("isCompleteHtmlDocument", () => {
  it("accepts a complete document (doctype + closing html)", () => {
    expect(isCompleteHtmlDocument("<!DOCTYPE html><html><body>x</body></html>")).toBe(true)
    expect(isCompleteHtmlDocument("  <html>x</html>  ")).toBe(true)
  })

  it("rejects a truncated document with no closing </html>", () => {
    expect(isCompleteHtmlDocument("<!DOCTYPE html><html><head><style>.a{}")).toBe(false)
  })

  it("rejects text that doesn't open as an HTML document", () => {
    expect(isCompleteHtmlDocument("Sure, here is your page </html>")).toBe(false)
    expect(isCompleteHtmlDocument("")).toBe(false)
  })
})
