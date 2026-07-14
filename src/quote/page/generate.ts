/**
 * Quote page generator (LLM).
 *
 * Asks an LLM to author a complete, self-contained, **bespoke** HTML proposal
 * page for a Quote — one per proposal, not poured into a fixed template. The
 * model gets the Propaganda brand guard-rails (coral identity, type pairing),
 * the real quote data, and the booking CTA, and is otherwise free to design the
 * page around this specific engagement. The result is hosted on Vercel Blob and
 * served from `/q/:quoteId` (see `./serve`).
 *
 * This replaces the PDF's `generateQuoteHtml`: same idea (LLM formats the quote
 * into HTML) but the output is a live, interactive web page rather than a static
 * print document, so the prompt invites motion and interactivity instead of
 * forbidding them.
 *
 * The page is strictly client-facing: it must render only the work and the
 * prices (scope + tiers), never the internal `assumptions` / `uncertainty`.
 * Output is validated to be an HTML document; a failure throws so the caller can
 * fall back to the deterministic template (`./render`).
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateText, type LanguageModel } from "ai"
import { env } from "../../env"
import { aiTelemetry } from "../../observability/langfuse"
import type { Quote, QuoteTier } from "../../shared/types"
import { SERVICES_CATALOG } from "../services-catalog"
import { buildQuotePageMeta, renderQuotePageMetaTags } from "./meta"
import { referenceQuotePageHtml } from "./reference"

export interface GenerateQuotePageInput {
  readonly quote: Quote
  /** Client/company name for the header, when resolvable. */
  readonly clientName?: string | undefined
  /** Cal.com (or other) scheduling link for the primary CTA. */
  readonly bookingUrl?: string | undefined
}

export interface GenerateQuotePageDeps {
  readonly generateText: (input: {
    readonly model: LanguageModel
    readonly prompt: string
    readonly maxOutputTokens: number
  }) => Promise<{ readonly text: string }>
  readonly servicesCatalog: string
}

const defaultDeps: GenerateQuotePageDeps = {
  // Telemetry attaches here rather than in the injected interface so tests'
  // fake generateText implementations stay untouched.
  generateText: async (input) =>
    generateText({ ...input, telemetry: aiTelemetry("quote-page-html") }),
  servicesCatalog: SERVICES_CATALOG,
}

/**
 * A full bespoke page (styles + markup + a little JS) runs well past a model's
 * default output cap. Without an explicit budget the model silently truncates the
 * document mid-`<style>` — which is exactly the "empty white screen" we shipped:
 * a cut-off page has no `<body>`, so nothing renders. Give it generous headroom.
 */
const MAX_OUTPUT_TOKENS = 32000

function defaultModel(): LanguageModel {
  const modelId = env.QUOTE_MODEL ?? "claude-opus-4-8"
  return anthropic(modelId) as unknown as LanguageModel
}

/**
 * Client-facing pricing options. Falls back to a single tier built from the
 * Quote's scope/price/timeline when none were derived, so the page always has at
 * least one option to render (mirrors the PDF / template fallback).
 */
function resolveTiers(quote: Quote): readonly QuoteTier[] {
  if (quote.tiers.length > 0) {
    return quote.tiers
  }
  return [
    {
      name: "Proposed scope",
      summary: quote.scope,
      deliverables: [quote.scope],
      price: quote.price,
      timeline: quote.timeline,
    },
  ]
}

function buildPrompt(input: GenerateQuotePageInput, servicesCatalog: string): string {
  const { quote, clientName, bookingUrl } = input

  const tiersText = resolveTiers(quote)
    .map((tier, i) => {
      const deliverables = tier.deliverables.length
        ? tier.deliverables.map((d) => `    - ${d}`).join("\n")
        : "    - (see summary)"
      return `${i + 1}. ${tier.name} — ${tier.price} (${tier.timeline})
   Summary: ${tier.summary}
   Deliverables:
${deliverables}`
    })
    .join("\n\n")

  const ctaInstruction = bookingUrl
    ? `Include a clear primary call-to-action to book a call with Bobby. The button/link MUST point to exactly this URL: ${bookingUrl} (open in a new tab). Make it prominent — a sticky bar or a hero CTA both work.`
    : `Include a clear primary call-to-action inviting the client to reply in their Slack thread with Propaganda to set up a call. There is no booking link, so do NOT invent one.`

  const metaTags = renderQuotePageMetaTags(buildQuotePageMeta(quote, clientName))

  return `You are a senior brand & web designer at Propaganda, a creative agency. Author a complete, self-contained, single-file HTML page that presents the proposal below to the client. This page is hosted publicly and is the client's first impression — make it feel bespoke to THIS engagement, premium, and confident. Do not produce a generic template.

Hard requirements:
- Return ONLY the complete HTML document, starting with <!DOCTYPE html>. No markdown code fences, no commentary.
- Fully self-contained: all CSS in a <style> tag and any JS inline in a <script> tag. You may load Google Fonts via <link>, but always include system fallbacks.
- In <head>, set <title>Quote from Propaganda</title> and include the following social-preview meta tags EXACTLY as given (verbatim, so the link unfurls correctly when shared):
${metaTags}
- Responsive (mobile → desktop), with visible keyboard focus states and \`prefers-reduced-motion\` respected.
- The page is a live web page, not a PDF: tasteful motion, hover states, and light interactivity (e.g. selectable pricing options) are encouraged where they aid the client. Keep it fast and avoid heavy libraries.

Brand identity (keep it unmistakably Propaganda):
- Coral is the signature accent: --coral #FF6B4A, --coral-deep #E85A3A, --coral-soft #FFE8E3. Background near #FDF8F6, ink #1A1A1A, muted #6B6B6B.
- Type pairing: "Syne" for display/headings, "Sora" for body. Use weight and scale with intention.
- Wordmark: "Propaganda." with the period in coral.

Reference proposal page (our house style — a DIFFERENT, sample engagement). Use it for the visual language, structure, and tone (header → scope → selectable tier cards → sticky CTA → disclaimer). Do NOT copy its content, and you are free to vary the layout to suit THIS proposal — but keep the coral identity and the same level of polish:
${referenceQuotePageHtml()}

Proposal data — use it verbatim; do not invent prices, timelines, deliverables, or scope:
- Prepared for: ${clientName ?? "the client"}
- The work (overall scope): ${quote.scope}
- Pricing options (most complete first):
${tiersText}

Service catalog (reference only — mention relevant services if they fit the scope, otherwise omit):
${servicesCatalog}

Content & tone:
- Lead with the work. Present each pricing option as its own card (name, summary, deliverables list, price, timeline). Render EVERY option above.
- ${ctaInstruction}
- This page is CLIENT-FACING: do NOT include any assumptions, caveats, open questions, internal notes, or uncertainty. Only the work and the prices as currently understood.
- Close with a short, warm disclaimer that these options reflect the current understanding of the brief and that a short intro call will clarify scope and tailor the right option. Do not promise anything beyond setting up that call.
- Page <title> should be "Quote from Propaganda".`
}

/**
 * True when `html` looks like a *complete* HTML document — it both opens with a
 * doctype/`<html>` and closes with `</html>`.
 *
 * The closing-tag check is the important half: a generation truncated by an
 * output-token cap still starts correctly but is cut off partway (typically
 * mid-`<style>`), leaving no `<body>` and rendering as a blank white page. We
 * refuse to host such a document (and refuse to serve an already-hosted one — see
 * `./serve`) so the deterministic template is used instead.
 */
export function isCompleteHtmlDocument(html: string): boolean {
  const lower = html.trim().toLowerCase()
  const opensCorrectly = lower.startsWith("<!doctype") || lower.startsWith("<html")
  return opensCorrectly && lower.includes("</html>")
}

/**
 * Generate the bespoke HTML proposal page for a Quote.
 *
 * Throws when the model does not return a usable, COMPLETE HTML document so the
 * caller can fall back to the deterministic template renderer. A truncated page
 * (e.g. the model hit its output cap) is treated as a failure, never hosted.
 */
export async function generateQuotePageHtml(
  input: GenerateQuotePageInput,
  deps: GenerateQuotePageDeps = defaultDeps,
): Promise<string> {
  const { text } = await deps.generateText({
    model: defaultModel(),
    prompt: buildPrompt(input, deps.servicesCatalog),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  })

  const html = text.trim()

  if (!isCompleteHtmlDocument(html)) {
    throw new Error(
      "LLM did not return a complete HTML document for the quote page (missing doctype/<html> or closing </html>)",
    )
  }

  return html
}
