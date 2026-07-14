import { describe, expect, it, vi } from "vitest"
import { generateQuoteHtml } from "../../../../src/quote/pdf/html"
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
        deliverables: ["Positioning framework", "Messaging guide"],
        price: "$30k",
        timeline: "3 weeks",
      },
      {
        name: "Essential",
        summary: "Lean version",
        deliverables: ["Positioning framework"],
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

describe("generateQuoteHtml", () => {
  it("returns the LLM output when it is valid HTML", async () => {
    const html = "<!DOCTYPE html><html><body>Quote</body></html>"
    const deps = {
      generateText: vi.fn().mockResolvedValue({ text: html }),
    }

    const result = await generateQuoteHtml(
      { quote: makeQuote(), vendorName: "Propaganda", servicesCatalog: "# Services" },
      deps,
    )

    expect(result).toBe(html)
    expect(deps.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.anything(),
        prompt: expect.stringContaining("Brand strategy sprint"),
      }),
    )
  })

  it("passes quote data, vendor name, and services catalog to the prompt", async () => {
    const deps = {
      generateText: vi.fn().mockResolvedValue({
        text: "<!DOCTYPE html><html><body>Quote</body></html>",
      }),
    }

    await generateQuoteHtml(
      {
        quote: makeQuote(),
        vendorName: "Acme Studio",
        servicesCatalog: "## Brand Strategy\n- Positioning\n- Messaging",
      },
      deps,
    )

    const prompt = deps.generateText.mock.calls[0]?.[0]?.prompt as string
    expect(prompt).toContain("Acme Studio")
    // The client PDF presents the tiers, not the single internal price.
    expect(prompt).toContain("Comprehensive")
    expect(prompt).toContain("$30k")
    expect(prompt).toContain("$12k")
    expect(prompt).toContain("## Brand Strategy")
    // Internal-only fields must never reach the client-facing PDF prompt.
    expect(prompt).not.toContain("Client provides assets")
    expect(prompt).not.toContain("Stakeholder availability")
  })

  it("throws when the LLM does not return HTML", async () => {
    const deps = {
      generateText: vi.fn().mockResolvedValue({ text: "Here is your HTML: ..." }),
    }

    await expect(
      generateQuoteHtml(
        { quote: makeQuote(), vendorName: "Propaganda", servicesCatalog: "" },
        deps,
      ),
    ).rejects.toThrow("LLM did not return a valid HTML document for quote PDF")
  })

  it("accepts lowercase html tag output", async () => {
    const html = "<html><body>Quote</body></html>"
    const deps = {
      generateText: vi.fn().mockResolvedValue({ text: html }),
    }

    const result = await generateQuoteHtml(
      { quote: makeQuote(), vendorName: "Propaganda", servicesCatalog: "" },
      deps,
    )

    expect(result).toBe(html)
  })
})
