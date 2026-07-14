/**
 * Dynamic OG (social preview) image for the Quote page.
 *
 * Served at `/q/:quoteId/og.png` and referenced by the page's `og:image` meta
 * tag (see `./meta`), so a shared quote link unfurls in Slack into a branded
 * 1200×630 card: the Propaganda wordmark, who it's for, and the price range.
 * Built with `@vercel/og` (Satori), which renders an element tree to a PNG — no
 * headless browser. The element tree is plain objects (no JSX/React), so the
 * builder is a pure function the unit tests can assert on.
 *
 * Client-safe: it shows only the client name and the tier price range, never the
 * internal scope detail, assumptions, or uncertainty.
 */

import { ImageResponse } from "@vercel/og"
import type { Quote } from "../../shared/types"

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

const COLORS = {
  coral: "#FF6B4A",
  bg: "#FDF8F6",
  ink: "#1A1A1A",
  muted: "#6B6B6B",
}

/** The price range across a Quote's tiers, e.g. "$16,000 – $48,000". */
export function quoteOgPriceLine(quote: Quote): string {
  const prices = quote.tiers.map((t) => t.price)
  if (prices.length === 0) {
    return quote.price
  }
  // Tiers are ordered highest → lowest, so the first is the top of the range.
  const high = prices[0]
  const low = prices[prices.length - 1]
  return low === high ? `${high}` : `${low} – ${high}`
}

/** The headline shown on the card. */
export function quoteOgHeading(clientName: string | undefined): string {
  return clientName ? clientName : "Your proposal"
}

/**
 * Build the Satori element tree for a Quote's OG card. Returns a plain object so
 * it can be asserted on without rendering an image.
 */
export function buildQuoteOgElement(quote: Quote, clientName: string | undefined): unknown {
  return {
    type: "div",
    props: {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        background: COLORS.bg,
        color: COLORS.ink,
        position: "relative",
      },
      children: [
        // Coral glow in the top-right corner — the brand's signature flourish.
        {
          type: "div",
          props: {
            style: {
              position: "absolute",
              top: "-220px",
              right: "-160px",
              width: "560px",
              height: "560px",
              borderRadius: "9999px",
              backgroundImage: `radial-gradient(circle, ${COLORS.coral}33 0%, ${COLORS.bg}00 70%)`,
            },
          },
        },
        // Wordmark.
        {
          type: "div",
          props: {
            style: { display: "flex", fontSize: 40, fontWeight: 700, letterSpacing: "-0.02em" },
            children: [
              { type: "span", props: { children: "Propaganda" } },
              { type: "span", props: { style: { color: COLORS.coral }, children: "." } },
            ],
          },
        },
        // Headline block.
        {
          type: "div",
          props: {
            style: { display: "flex", flexDirection: "column" },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    fontSize: 24,
                    fontWeight: 600,
                    letterSpacing: "0.14em",
                    color: COLORS.coral,
                    marginBottom: "18px",
                  },
                  children: "PROPOSAL",
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    fontSize: 84,
                    fontWeight: 800,
                    lineHeight: 1.04,
                    letterSpacing: "-0.03em",
                  },
                  children: quoteOgHeading(clientName),
                },
              },
              {
                type: "div",
                props: {
                  style: { fontSize: 40, color: COLORS.muted, marginTop: "24px" },
                  children: quoteOgPriceLine(quote),
                },
              },
            ],
          },
        },
        // Footer prompt.
        {
          type: "div",
          props: {
            style: { fontSize: 26, color: COLORS.muted },
            children: "Pick your option · Book a call",
          },
        },
      ],
    },
  }
}

/** Render a Quote's OG card to a PNG `ImageResponse` (1200×630). */
export function renderQuoteOgImage(quote: Quote, clientName: string | undefined): ImageResponse {
  // biome-ignore lint/suspicious/noExplicitAny: Satori accepts the plain element object; the builder is intentionally untyped to avoid a JSX/React types dep.
  return new ImageResponse(buildQuoteOgElement(quote, clientName) as any, {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    // Moderate cache so an edited quote's card refreshes within a few minutes,
    // while still letting unfurlers reuse it (they cache aggressively anyway).
    headers: { "cache-control": "public, max-age=300" },
  })
}
