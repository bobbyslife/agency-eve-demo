/**
 * Resolve a public Quote page request.
 *
 * The proposal page is authored per-quote by an LLM (`./generate`) and hosted on
 * Vercel Blob (`./blob`); `/q/:quoteId` is a stable, branded entry point that
 * resolves to the blob-hosted page for the Quote's current version:
 *
 *   1. Load the Quote (missing → friendly 404, not a throw).
 *   2. If the page for this version is already in Blob, redirect to it.
 *   3. Otherwise generate it, upload to Blob, and redirect to the new blob.
 *   4. If generation fails, serve the deterministic coral template (`./render`)
 *      inline so the client always sees a usable page; the next view retries
 *      generation.
 *
 * The version-stamped blob key (see `./blob`) means an edited Quote
 * automatically regenerates on its next view — the link never goes stale.
 *
 * For the MVP the page is public: anyone with the link (a Quote's unguessable
 * UUID) can view it. The Quote id is the capability; there is no per-viewer check.
 */

import { log } from "../../audit/logger"
import { findClientNameByRequestId } from "../../clients/lookup"
import { env } from "../../env"
import { NotFoundError } from "../../shared/errors"
import type { Quote, QuoteId, RequestId } from "../../shared/types"
import { getQuoteById } from "../store"
import { findQuotePageBlobUrl, putQuotePageBlob, quotePageBlobKey } from "./blob"
import { generateQuotePageHtml, isCompleteHtmlDocument } from "./generate"
import { renderQuotePage } from "./render"

/**
 * Always inline HTML to serve from `/q/:quoteId`.
 *
 * We serve the page's HTML through our own route rather than redirecting to the
 * Blob URL, because Vercel Blob serves `text/html` as a download (attachment)
 * for security — a redirect would make the browser download the page instead of
 * rendering it. Proxying it here lets us return `content-type: text/html`
 * inline, and keeps the branded `/q/:id` URL.
 *
 * `warm` is set on the cold-miss fallback: the page for this version is not in
 * Blob yet, so we serve the deterministic template immediately (never block a
 * request on the LLM) and the caller generates+hosts the bespoke page in the
 * background so the next view serves it.
 */
export type QuotePageResult = {
  readonly status: 200 | 404
  readonly html: string
  readonly warm?: Quote
}

export interface ServeQuotePageDeps {
  readonly getQuoteById: (quoteId: QuoteId) => Promise<Quote>
  readonly resolveClientName: (requestId: RequestId) => Promise<string | undefined>
  readonly findQuotePageBlobUrl: (key: string) => Promise<string | null>
  /** Fetch an already-hosted page's HTML by URL; `null` when it no longer resolves. */
  readonly fetchHostedHtml: (url: string) => Promise<string | null>
  readonly generateQuotePageHtml: (input: {
    readonly quote: Quote
    readonly clientName?: string | undefined
    readonly bookingUrl?: string | undefined
  }) => Promise<string>
  readonly putQuotePageBlob: (key: string, html: string) => Promise<string>
  readonly logActivity: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  readonly bookingUrl: string | undefined
}

/** Download an already-hosted page's HTML, returning `null` on any non-OK response. */
async function defaultFetchHostedHtml(url: string): Promise<string | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) {
      return null
    }
    return await response.text()
  } catch {
    return null
  }
}

const defaultDeps: ServeQuotePageDeps = {
  getQuoteById,
  resolveClientName: findClientNameByRequestId,
  findQuotePageBlobUrl,
  fetchHostedHtml: defaultFetchHostedHtml,
  generateQuotePageHtml: async (input) => generateQuotePageHtml(input),
  putQuotePageBlob,
  logActivity: log,
  bookingUrl: env.BOBBY_BOOKING_URL,
}

const ACTOR = "system:quote-page"

/** Minimal on-brand 404 for a Quote link that no longer resolves. */
function notFoundHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Quote not found</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #FDF8F6; color: #1A1A1A;
      font-family: system-ui, sans-serif; text-align: center; padding: 24px;
    }
    h1 { font-size: 22px; margin: 0 0 10px; }
    p { color: #6B6B6B; margin: 0; max-width: 40ch; }
    .dot { color: #FF6B4A; }
  </style>
</head>
<body>
  <div>
    <h1>We couldn't find that quote<span class="dot">.</span></h1>
    <p>The link may have expired or been mistyped. Reply in your thread with Propaganda and we'll resend it.</p>
  </div>
</body>
</html>
`
}

/**
 * Ensure the Quote's page for its current version exists in Blob and return its
 * public URL. Generates and uploads it when missing. Throws on a generation or
 * upload failure so callers can choose how to degrade.
 */
async function ensureQuotePageUrl(
  quote: Quote,
  clientName: string | undefined,
  deps: ServeQuotePageDeps,
): Promise<string> {
  const key = quotePageBlobKey(quote)

  const existing = await deps.findQuotePageBlobUrl(key)
  if (existing) {
    // Reuse the hosted page only if it's actually a complete document. A
    // previously-hosted truncated page (the "white screen" bug) is treated as
    // missing so we regenerate and overwrite it rather than keep serving garbage.
    const hosted = await deps.fetchHostedHtml(existing)
    if (hosted && isCompleteHtmlDocument(hosted)) {
      return existing
    }
  }

  const html = await deps.generateQuotePageHtml({
    quote,
    clientName,
    bookingUrl: deps.bookingUrl,
  })
  return deps.putQuotePageBlob(key, html)
}

/**
 * Resolve the response for `/q/:quoteId`. See the module docstring for the flow.
 *
 * Critically, this NEVER blocks the request on the LLM: if the page for this
 * version is already hosted in Blob we fetch and return its HTML (served inline
 * by the route, not redirected — Blob would otherwise force a download);
 * otherwise we serve the deterministic template immediately and flag `warm` so
 * the route generates and hosts the bespoke page in the background. (Quotes are
 * normally pre-generated before their link is ever shared — see
 * {@link ensureQuotePageHosted} — so the hosted path is the common case and the
 * template fallback is only for un-warmed or just-edited links.)
 */
export async function serveQuotePage(
  quoteId: QuoteId,
  deps: ServeQuotePageDeps = defaultDeps,
): Promise<QuotePageResult> {
  let quote: Quote
  try {
    quote = await deps.getQuoteById(quoteId)
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { status: 404, html: notFoundHtml() }
    }
    throw error
  }

  const existing = await deps.findQuotePageBlobUrl(quotePageBlobKey(quote))
  if (existing) {
    const hosted = await deps.fetchHostedHtml(existing)
    // Only serve the hosted page if it's a complete document. A truncated blob
    // (the "white screen" bug) is treated like a miss: serve the template now and
    // warm the real page in the background, which regenerates and overwrites it.
    if (hosted && isCompleteHtmlDocument(hosted)) {
      return { status: 200, html: hosted }
    }
    // The blob URL no longer resolves (pruned) or the hosted page is incomplete —
    // fall through to the template and regenerate in the background.
  }

  // Cold miss — the bespoke page isn't hosted yet. Serve the on-brand template
  // now (instant) and let the route warm the real page in the background.
  const clientName = await deps.resolveClientName(quote.requestId)
  return {
    status: 200,
    html: renderQuotePage({ quote, clientName, bookingUrl: deps.bookingUrl }),
    warm: quote,
  }
}

/**
 * Generate and host a Quote's page for its current version, returning its public
 * Blob URL. Reuses an already-hosted page; otherwise generates the bespoke HTML
 * and uploads it. Throws on a generation or upload failure.
 *
 * Call this BEFORE sharing a quote link so the link is never handed out before
 * the page is ready (the client must never receive a not-yet-generated link).
 */
export async function ensureQuotePageHosted(
  quote: Quote,
  deps: ServeQuotePageDeps = defaultDeps,
): Promise<string> {
  const clientName = await deps.resolveClientName(quote.requestId)
  return ensureQuotePageUrl(quote, clientName, deps)
}

/**
 * Pre-generate and host a Quote's page so the first viewer redirects instantly.
 *
 * Best-effort wrapper around {@link ensureQuotePageHosted}: failures are
 * swallowed to the audit log, since a cold page is still served (as the
 * template) and regenerated by the route's background warm. Used where a missing
 * page must not break the surrounding flow (the admin review post, the route's
 * own background warm).
 */
export async function warmQuotePage(
  quote: Quote,
  deps: ServeQuotePageDeps = defaultDeps,
): Promise<void> {
  try {
    await ensureQuotePageHosted(quote, deps)
  } catch (error) {
    await deps.logActivity(ACTOR, "quote.page-warm-failed", "quote", quote.id, {
      error: String(error),
    })
  }
}
