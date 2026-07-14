/**
 * Social/preview meta tags for the Quote page.
 *
 * The quote link is shared in Slack (and elsewhere), so it needs Open Graph and
 * Twitter Card tags to unfurl into a branded preview with a title, description,
 * and the dynamic OG image (`/q/:id/og.png`, see `./og`). This module is the
 * single source for those tags so the deterministic template (`./render`) and
 * the LLM-generated page (`./generate`) emit exactly the same markup.
 */

import type { Quote } from "../../shared/types"
import { quotePageOgUrl, quotePageUrl } from "./url"

export interface QuotePageMeta {
  readonly title: string
  readonly description: string
  /** Absolute canonical URL of the page. */
  readonly pageUrl: string
  /** Absolute URL of the dynamic OG image. */
  readonly ogImageUrl: string
}

/** Escape a string for use inside a double-quoted HTML attribute. */
function escAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** A short, client-safe one-liner describing the proposal for the unfurl. */
function metaDescription(quote: Quote, clientName: string | undefined): string {
  const who = clientName ? `${clientName}: ` : ""
  const scope = quote.scope.length > 140 ? `${quote.scope.slice(0, 137)}…` : quote.scope
  return `${who}${scope} — pick your option and book a call with Propaganda.`
}

/** Resolve the meta values for a Quote's page. */
export function buildQuotePageMeta(quote: Quote, clientName?: string): QuotePageMeta {
  return {
    title: clientName ? `Proposal for ${clientName} — Propaganda` : "Your proposal from Propaganda",
    description: metaDescription(quote, clientName),
    pageUrl: quotePageUrl(quote.id),
    ogImageUrl: quotePageOgUrl(quote.id),
  }
}

/**
 * Render the Open Graph + Twitter Card `<meta>` block for a Quote page. Returned
 * as a single indented string ready to drop into `<head>`.
 */
export function renderQuotePageMetaTags(meta: QuotePageMeta): string {
  const title = escAttr(meta.title)
  const description = escAttr(meta.description)
  const pageUrl = escAttr(meta.pageUrl)
  const ogImageUrl = escAttr(meta.ogImageUrl)

  return [
    `<meta name="description" content="${description}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Propaganda">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:url" content="${pageUrl}">`,
    `<meta property="og:image" content="${ogImageUrl}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
    `<meta name="twitter:image" content="${ogImageUrl}">`,
  ].join("\n  ")
}
