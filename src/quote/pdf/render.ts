/**
 * HTML-to-PDF rendering via the Apify `url-to-pdf-converter` actor.
 *
 * Replaces the previous in-sandbox Playwright/Chromium render, which kept
 * failing in production (missing OS libs, cold-start fragility). The actor runs
 * headless Chrome on Apify's infrastructure and returns a PDF.
 *
 * The actor converts a URL, not raw HTML, so we host the self-contained quote
 * HTML at an unguessable public Vercel Blob URL, hand that URL to the actor, and
 * delete the temporary HTML once the PDF is rendered.
 */

import { randomUUID } from "node:crypto"
import { del, put } from "@vercel/blob"
import { env } from "../../env"

/** lexis-solutions/url-to-pdf-converter — overridable for tests/alternate actors. */
const ACTOR_ID = env.APIFY_QUOTE_PDF_ACTOR_ID ?? "tIcWXjaNli9oRrhiK"
const APIFY_BASE = "https://api.apify.com/v2"

export interface RenderHtmlToPdfInput {
  readonly html: string
  /** Used only to name the temporary HTML blob; never trusted as identity. */
  readonly quoteId: string
}

interface ApifyDatasetItem {
  readonly pdfUrl?: string
}

/**
 * Render a self-contained HTML document to a PDF buffer.
 *
 * Throws when `APIFY_TOKEN` is unset, the actor run fails, or no PDF comes back,
 * so the caller surfaces a clear error instead of delivering a broken quote.
 */
export async function renderHtmlToPdf(input: RenderHtmlToPdfInput): Promise<Buffer> {
  const token = env.APIFY_TOKEN
  if (!token) {
    throw new Error("APIFY_TOKEN is not configured; cannot render the Quote PDF")
  }

  // Host the HTML so the URL-only actor can fetch it. The random suffix keeps
  // the URL unguessable for the short window it exists.
  const htmlBlob = await put(`quotes/html/${input.quoteId}-${randomUUID()}.html`, input.html, {
    access: "public",
    contentType: "text/html; charset=utf-8",
  })

  try {
    const runUrl = `${APIFY_BASE}/acts/${ACTOR_ID}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`
    const runResponse = await fetch(runUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ startUrls: [{ url: htmlBlob.url }] }),
    })

    if (!runResponse.ok) {
      const body = await runResponse.text().catch(() => "")
      throw new Error(`Apify PDF actor run failed (${runResponse.status}): ${body.slice(0, 500)}`)
    }

    const items = (await runResponse.json()) as ApifyDatasetItem[]
    const pdfUrl = items[0]?.pdfUrl
    if (!pdfUrl) {
      throw new Error("Apify PDF actor returned no pdfUrl in its dataset output")
    }

    // The PDF lives in the run's key-value store (private), so the token is
    // required to download it.
    const pdfResponse = await fetch(`${pdfUrl}?token=${encodeURIComponent(token)}`)
    if (!pdfResponse.ok) {
      throw new Error(`Failed to download the rendered Quote PDF (${pdfResponse.status})`)
    }

    return Buffer.from(await pdfResponse.arrayBuffer())
  } finally {
    // Best-effort cleanup; a leftover temp HTML must never fail the render.
    await del(htmlBlob.url).catch(() => {})
  }
}
