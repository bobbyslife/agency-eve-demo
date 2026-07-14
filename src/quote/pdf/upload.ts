/**
 * Vercel Blob upload for generated Quote PDFs.
 */

import { put } from "@vercel/blob"

export interface UploadQuotePdfInput {
  readonly quoteId: string
  readonly pdfBuffer: Buffer
}

export interface UploadQuotePdfResult {
  readonly url: string
  readonly pathname: string
}

/**
 * Upload a Quote PDF to Vercel Blob.
 *
 * The caller must have `BLOB_READ_WRITE_TOKEN` configured in the environment.
 */
export async function uploadQuotePdf(input: UploadQuotePdfInput): Promise<UploadQuotePdfResult> {
  const pathname = `quotes/${input.quoteId}.pdf`
  const blob = await put(pathname, input.pdfBuffer, {
    access: "public",
    contentType: "application/pdf",
  })

  return {
    url: blob.url,
    pathname,
  }
}
