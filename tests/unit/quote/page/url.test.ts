import { describe, expect, it } from "vitest"
import {
  quotePageBaseUrl,
  quotePageOgPath,
  quotePageOgUrl,
  quotePagePath,
  quotePageUrl,
} from "../../../../src/quote/page/url"

describe("quote page url", () => {
  it("builds the path from the quote id", () => {
    expect(quotePagePath("quote-1")).toBe("/q/quote-1")
  })

  it("prefers the explicit public base URL and strips a trailing slash", () => {
    expect(
      quotePageBaseUrl({
        QUOTE_PUBLIC_BASE_URL: "https://quotes.propaganda.dev/",
        VERCEL_PROJECT_PRODUCTION_URL: "propagency.vercel.app",
      }),
    ).toBe("https://quotes.propaganda.dev")
  })

  it("falls back to the stable Vercel production host before the deployment host", () => {
    expect(
      quotePageBaseUrl({
        VERCEL_PROJECT_PRODUCTION_URL: "propagency.vercel.app",
        VERCEL_URL: "propagency-abc123.vercel.app",
      }),
    ).toBe("https://propagency.vercel.app")
  })

  it("uses the deployment host when no production host is set", () => {
    expect(quotePageBaseUrl({ VERCEL_URL: "propagency-abc123.vercel.app" })).toBe(
      "https://propagency-abc123.vercel.app",
    )
  })

  it("falls back to localhost when nothing is configured", () => {
    expect(quotePageBaseUrl({})).toBe("http://localhost:3000")
  })

  it("joins the base and path into an absolute link", () => {
    expect(
      quotePageUrl("quote-1", { VERCEL_PROJECT_PRODUCTION_URL: "propagency.vercel.app" }),
    ).toBe("https://propagency.vercel.app/q/quote-1")
  })

  it("builds the OG image path and absolute URL", () => {
    expect(quotePageOgPath("quote-1")).toBe("/q/quote-1/og.png")
    expect(
      quotePageOgUrl("quote-1", { VERCEL_PROJECT_PRODUCTION_URL: "propagency.vercel.app" }),
    ).toBe("https://propagency.vercel.app/q/quote-1/og.png")
  })
})
