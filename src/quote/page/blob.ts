/**
 * Vercel Blob hosting for generated Quote pages.
 *
 * Each proposal's HTML is stored at a **version-stamped** key
 * (`quotes/<quoteId>/<updatedAt-ms>.html`). The version stamp means any edit to
 * the Quote (which bumps `updatedAt`) produces a fresh key, so the cache
 * self-invalidates: `/q/:quoteId` always resolves to the page for the Quote's
 * current state, and an unchanged Quote reuses the already-generated blob.
 *
 * Because keys are immutable per version, the blobs can be cached aggressively
 * at the edge and in the browser.
 */

import { head, put } from "@vercel/blob"
import type { Quote } from "../../shared/types"

/** Cache the immutable, version-stamped page blob for a year. */
const ONE_YEAR_SECONDS = 31_536_000

/** The version-stamped blob key for a Quote's current state. */
export function quotePageBlobKey(quote: Pick<Quote, "id" | "updatedAt">): string {
  return `quotes/${quote.id}/${quote.updatedAt.getTime()}.html`
}

/**
 * Return the public URL of an already-stored page blob, or `null` when it has
 * not been generated yet. Any lookup error is treated as "not present" so the
 * caller falls through to (re)generation rather than failing the request.
 */
export async function findQuotePageBlobUrl(key: string): Promise<string | null> {
  try {
    const blob = await head(key)
    return blob.url
  } catch {
    return null
  }
}

/**
 * Upload a generated page's HTML to its version-stamped key and return the
 * public URL. Overwrites are allowed so a concurrent regeneration of the same
 * version is idempotent rather than an error.
 */
export async function putQuotePageBlob(key: string, html: string): Promise<string> {
  const blob = await put(key, html, {
    access: "public",
    contentType: "text/html; charset=utf-8",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: ONE_YEAR_SECONDS,
  })
  return blob.url
}
