/**
 * Reference quote proposal page for the generator.
 *
 * The LLM page generator (`./generate`) is given creative latitude, but it still
 * needs a concrete house-style example to anchor on so every proposal reads as
 * unmistakably Propaganda. This module renders the deterministic coral template
 * (`./render`) against a fully populated *sample* quote and exposes it as that
 * reference — so the example the model sees is always exactly our current
 * template, never a copy that can drift out of sync.
 *
 * The sample is fictional (a made-up client and engagement) purely to show the
 * structure: header, scope, three selectable tiers, sticky CTA, disclaimer.
 */

import type { Quote } from "../../shared/types"
import { QuoteId, RequestId, VendorId } from "../../shared/types"
import { renderQuotePage } from "./render"

/** A fully populated, fictional Quote used only to render the reference page. */
export const SAMPLE_QUOTE: Quote = {
  id: QuoteId("sample-0000-0000-0000-000000000000"),
  requestId: RequestId("sample-request"),
  vendorId: VendorId("sample-vendor"),
  scope:
    "A six-week brand refresh for Lumen Coffee: sharpen the positioning, redraw the visual identity, and ship a new homepage that turns first-time visitors into subscribers.",
  timeline: "6 weeks",
  price: "$48,000",
  tiers: [
    {
      name: "Comprehensive",
      summary: "The full refresh — strategy, identity, and a built homepage.",
      deliverables: [
        "Positioning & messaging framework",
        "Logo system + full visual identity",
        "Designed & built homepage (responsive)",
        "Brand guidelines and asset kit",
      ],
      price: "$48,000",
      timeline: "6 weeks",
    },
    {
      name: "Standard",
      summary: "Identity and homepage design, with the strategy trimmed to essentials.",
      deliverables: [
        "Core positioning statement",
        "Logo system + visual identity",
        "Homepage design (handoff-ready)",
      ],
      price: "$32,000",
      timeline: "4 weeks",
    },
    {
      name: "Essential",
      summary: "A focused identity sprint to get the look right, fast.",
      deliverables: ["Logo refresh", "Color & type system", "One-page brand snapshot"],
      price: "$16,000",
      timeline: "2 weeks",
    },
  ],
  // Internal-only fields are never rendered on the page; present here only to
  // satisfy the Quote shape for the sample.
  assumptions: [],
  uncertainty: [],
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
}

let cached: string | undefined

/**
 * The reference proposal page HTML (the coral template rendered against
 * {@link SAMPLE_QUOTE}). Cached after first render.
 */
export function referenceQuotePageHtml(): string {
  if (cached === undefined) {
    cached = renderQuotePage({
      quote: SAMPLE_QUOTE,
      clientName: "Lumen Coffee Co.",
      bookingUrl: "https://cal.com/propaganda/intro",
    })
  }
  return cached
}
