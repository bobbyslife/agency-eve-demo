/**
 * Get-or-regenerate a Quote PDF as a buffer ready to attach to Slack.
 *
 * When a Quote was already delivered, its rendered PDF lives in Vercel Blob and
 * its URL is stored on the Quote (`pdfUrl`). Re-fetching that blob is far cheaper
 * than re-rendering — it skips the LLM HTML pass and the sandbox Chromium render
 * — so this reuses the stored PDF when it is present and still downloadable.
 *
 * When there is no stored PDF, or the stored URL no longer resolves (the blob
 * was pruned, or the original generation/upload had failed and left `pdfUrl`
 * empty), it regenerates the PDF, re-uploads it to Blob, and persists the fresh
 * URL on the Quote so the next caller hits the cheap path again. Re-uploading is
 * best-effort: a storage hiccup must not stop the caller from getting the bytes
 * it asked for, so the buffer is returned regardless.
 */

import { log } from "../../audit/logger"
import type { Quote } from "../../shared/types"
import { generateQuotePdf } from "./generate"
import { uploadQuotePdf } from "./upload"

export interface EnsureQuotePdfDeps {
  /**
   * Download an already-stored PDF by URL. Returns the bytes, or `null` when the
   * URL no longer resolves (404/expired/network), which forces a regenerate.
   */
  readonly fetchStoredPdf: (url: string) => Promise<Buffer | null>
  readonly generateQuotePdf: (input: {
    readonly quote: Quote
    readonly vendorName: string
  }) => Promise<Buffer>
  readonly uploadQuotePdf: (input: {
    readonly quoteId: string
    readonly pdfBuffer: Buffer
  }) => Promise<{ readonly url: string }>
  readonly updateQuote: (
    actor: string,
    quoteId: Quote["id"],
    updates: { readonly pdfUrl?: string },
  ) => Promise<void>
  readonly logActivity: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
}

/** Download a stored PDF, returning `null` on any non-OK response or error. */
async function defaultFetchStoredPdf(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) {
      return null
    }
    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    return buffer.byteLength > 0 ? buffer : null
  } catch {
    return null
  }
}

const defaultDeps: EnsureQuotePdfDeps = {
  fetchStoredPdf: defaultFetchStoredPdf,
  generateQuotePdf,
  uploadQuotePdf,
  // `updateQuote` is imported lazily to avoid a static cycle through the store;
  // see below.
  updateQuote: async (actor, quoteId, updates) => {
    const { updateQuote } = await import("../store")
    await updateQuote(actor, quoteId, updates)
  },
  logActivity: log,
}

const ENSURE_ACTOR = "system:quote-pdf"

/**
 * Return a renderable PDF buffer for a Quote, regenerating and re-persisting it
 * when no usable stored PDF exists. See the module docstring for the reuse vs.
 * regenerate rules.
 */
export async function ensureQuotePdfBuffer(
  quote: Quote,
  deps: EnsureQuotePdfDeps = defaultDeps,
): Promise<Buffer> {
  if (quote.pdfUrl) {
    const stored = await deps.fetchStoredPdf(quote.pdfUrl)
    if (stored) {
      return stored
    }
  }

  // No stored PDF, or it no longer resolves — render a fresh one. `vendorName` is
  // resolved inside generateQuotePdf from the Quote's vendor id, so "" is a safe
  // placeholder (mirrors the client-messenger delivery path).
  const buffer = await deps.generateQuotePdf({ quote, vendorName: "" })

  // Persist the regenerated PDF so the next request hits the cheap reuse path.
  // Best-effort: the caller already has the bytes, so a storage failure only
  // costs a future re-render, never this delivery.
  try {
    const { url } = await deps.uploadQuotePdf({ quoteId: quote.id, pdfBuffer: buffer })
    await deps.updateQuote(ENSURE_ACTOR, quote.id, { pdfUrl: url })
  } catch (error) {
    await deps.logActivity(ENSURE_ACTOR, "quote.pdf-store-failed", "quote", quote.id, {
      error: String(error),
    })
  }

  return buffer
}
