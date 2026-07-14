/**
 * Quote HTML generator.
 *
 * Builds a self-contained HTML document for a Quote by asking an LLM to format
 * the quote fields and service catalog reference. A single reference HTML
 * example is embedded in the prompt so the model knows the desired structure
 * and styling; no external template file is used.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateText, type LanguageModel } from "ai"
import { env } from "../../env"
import { aiTelemetry } from "../../observability/langfuse"
import type { Quote, QuoteTier } from "../../shared/types"

const REFERENCE_HTML_EXAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Quote from Propaganda</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;700;800&family=Sora:wght@300;400;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --coral: #FF6B4A;
      --coral-deep: #E85A3A;
      --coral-soft: #FFE8E3;
      --bg: #FDF8F6;
      --ink: #1A1A1A;
      --muted: #6B6B6B;
      --paper: #FFFFFF;
    }
    * { box-sizing: border-box; }
    body {
      font-family: "Sora", system-ui, sans-serif;
      color: var(--ink);
      line-height: 1.55;
      margin: 0;
      padding: 0;
      background: var(--bg);
    }
    .page {
      min-height: 100vh;
      padding: 56px 64px;
      position: relative;
      overflow: hidden;
    }
    .page::before {
      content: "";
      position: absolute;
      top: -180px;
      right: -120px;
      width: 520px;
      height: 520px;
      background: radial-gradient(circle, rgba(255,107,74,0.22) 0%, rgba(255,107,74,0) 70%);
      border-radius: 50%;
      z-index: 0;
    }
    .page::after {
      content: "";
      position: absolute;
      bottom: -120px;
      left: -80px;
      width: 360px;
      height: 360px;
      background: radial-gradient(circle, rgba(255,107,74,0.14) 0%, rgba(255,107,74,0) 70%);
      border-radius: 50%;
      z-index: 0;
    }
    .container {
      position: relative;
      z-index: 1;
      max-width: 760px;
      margin: 0 auto;
    }
    header {
      margin-bottom: 40px;
      padding-bottom: 28px;
      border-bottom: 2px solid var(--coral);
    }
    .brand {
      font-family: "Syne", sans-serif;
      font-weight: 800;
      font-size: 32px;
      letter-spacing: -0.03em;
      margin: 0 0 8px;
      color: var(--ink);
    }
    .brand span { color: var(--coral); }
    .meta {
      font-size: 13px;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    h2 {
      font-family: "Syne", sans-serif;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--coral-deep);
      margin: 0 0 10px;
      font-weight: 700;
    }
    .value {
      font-size: 15px;
      margin: 0;
      color: var(--ink);
    }
    .price {
      font-family: "Syne", sans-serif;
      font-size: 42px;
      font-weight: 800;
      color: var(--coral);
      margin: 6px 0 0;
      letter-spacing: -0.02em;
    }
    .card {
      background: var(--paper);
      border-radius: 16px;
      padding: 28px 32px;
      margin-bottom: 20px;
      box-shadow: 0 4px 24px rgba(26,26,26,0.04);
    }
    ul {
      padding-left: 18px;
      margin: 0;
    }
    li {
      margin-bottom: 8px;
      font-size: 14px;
    }
    .muted {
      color: var(--muted);
      font-size: 14px;
      margin: 0;
    }
    footer {
      margin-top: 44px;
      padding-top: 24px;
      border-top: 1px solid rgba(255,107,74,0.25);
      font-size: 12px;
      color: var(--muted);
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="container">
      <header>
        <h1 class="brand">Propaganda<span>.</span></h1>
        <div class="meta">Quote for Client Name — Valid for 30 days</div>
      </header>

      <div class="card">
        <h2>The Work</h2>
        <p class="value">A concise description of the engagement and what Propaganda will deliver.</p>
      </div>

      <h2 style="margin-top:32px">Your Options</h2>

      <div class="card">
        <h2>Comprehensive</h2>
        <p class="value">Everything included — the most complete version of the work.</p>
        <ul>
          <li>A deliverable included at this tier.</li>
        </ul>
        <p class="price">$XX,XXX</p>
        <p class="muted">Timeline: 2–3 weeks</p>
      </div>

      <div class="card">
        <h2>Standard</h2>
        <p class="value">The core outcome with the nice-to-haves trimmed.</p>
        <ul>
          <li>A deliverable included at this tier.</li>
        </ul>
        <p class="price">$XX,XXX</p>
        <p class="muted">Timeline: 2 weeks</p>
      </div>

      <div class="card">
        <h2>Essential</h2>
        <p class="value">A lean, minimum-viable version of the work.</p>
        <ul>
          <li>A deliverable included at this tier.</li>
        </ul>
        <p class="price">$XX,XXX</p>
        <p class="muted">Timeline: 1 week</p>
      </div>

      <footer>
        These options reflect our current understanding of the brief. A short intro call will let us clarify the scope and tailor the right option for you. Prepared by Propaganda · Reply in this thread to set up the call.
      </footer>
    </div>
  </div>
</body>
</html>
`

export interface GenerateQuoteHtmlInput {
  readonly quote: Quote
  readonly vendorName: string
  readonly servicesCatalog: string
}

export interface GenerateQuoteHtmlDeps {
  readonly generateText: (input: {
    readonly model: LanguageModel
    readonly prompt: string
  }) => Promise<{ readonly text: string }>
}

const defaultDeps: GenerateQuoteHtmlDeps = {
  // Telemetry attaches here rather than in the injected interface so tests'
  // fake generateText implementations stay untouched.
  generateText: async (input) =>
    generateText({ ...input, telemetry: aiTelemetry("quote-pdf-html") }),
}

function defaultModel(): LanguageModel {
  const modelId = env.QUOTE_MODEL ?? "claude-opus-4-8"
  return anthropic(modelId) as unknown as LanguageModel
}

/**
 * Client-facing pricing tiers for the PDF. Falls back to a single tier built
 * from the Quote's scope/price/timeline when no tiers have been derived, so the
 * PDF still renders an option rather than an empty section.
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

function buildPrompt(input: GenerateQuoteHtmlInput): string {
  const { quote, vendorName, servicesCatalog } = input

  const tiersText = resolveTiers(quote)
    .map((tier, i) => {
      const deliverables = tier.deliverables.length
        ? tier.deliverables.map((d) => `  - ${d}`).join("\n")
        : "  - (see summary)"
      return `${i + 1}. ${tier.name} — ${tier.price} (${tier.timeline})
  Summary: ${tier.summary}
  Deliverables:
${deliverables}`
    })
    .join("\n\n")

  return `You are a precise document formatter. Turn the following quote details into a complete, self-contained HTML document that will be rendered to a PDF with Playwright. This document is sent directly to the client.

Use the reference HTML below as a guide for structure, styling, and tone. The output should keep the same distinctive, coral-forward visual identity but be populated with the actual quote data provided.

Reference HTML:
${REFERENCE_HTML_EXAMPLE}

Quote data:
- Vendor: ${vendorName}
- The work (overall scope): ${quote.scope}
- Pricing options (highest/most-complete first):
${tiersText}

Service catalog reference:
${servicesCatalog}

Instructions:
- Return ONLY the complete HTML document. Do not wrap it in markdown code fences.
- The HTML must be self-contained: all CSS must be in a <style> tag. You may load Google Fonts via <link> if you wish, but keep fallback fonts.
- Preserve the coral (#FF6B4A) color identity. It should remain the dominant accent color.
- Render a short "The Work" section describing the overall scope, then a separate card for EACH pricing option above (name, summary, its deliverables as a list, price, and timeline). Render every option provided.
- Use the exact quote data above. Do not invent prices, timelines, deliverables, or scope.
- This PDF is CLIENT-FACING: do NOT include any assumptions, caveats, open questions, internal notes, or uncertainty. Only the work and the prices as currently understood.
- End with a disclaimer that these options reflect our current understanding of the brief and that a short intro call will clarify the scope and tailor the right option. Do not promise anything beyond setting up that call.
- Include a "Service Catalog Reference" section at the end that briefly lists the relevant services from the catalog, if any are applicable to the scope. If none are clearly applicable, omit this section.
- Keep the design distinctive, professional, and suitable for A4 PDF output with comfortable margins.
- The page title should be "Quote from Propaganda".
- Avoid animations; the output is a static PDF.`
}

/**
 * Generate a self-contained HTML document for a Quote.
 *
 * The LLM formats the quote data and service catalog reference into a styled
 * HTML document that the sandbox can render to PDF with Playwright.
 */
export async function generateQuoteHtml(
  input: GenerateQuoteHtmlInput,
  deps: GenerateQuoteHtmlDeps = defaultDeps,
): Promise<string> {
  const { text } = await deps.generateText({
    model: defaultModel(),
    prompt: buildPrompt(input),
  })

  const html = text.trim()

  if (!html.toLowerCase().startsWith("<!doctype") && !html.toLowerCase().startsWith("<html")) {
    throw new Error("LLM did not return a valid HTML document for quote PDF")
  }

  return html
}
