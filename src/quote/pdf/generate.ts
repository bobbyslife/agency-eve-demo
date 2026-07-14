/**
 * Quote PDF generator.
 *
 * Generates a styled HTML document for the Quote using an LLM in the app
 * runtime, then renders it to PDF via the Apify `url-to-pdf-converter` actor
 * (see `./render`).
 */

import type { Quote } from "../../shared/types"
import { findVendorById } from "../../vendors/match"
import { SERVICES_CATALOG } from "../services-catalog"
import { generateQuoteHtml } from "./html"
import { renderHtmlToPdf } from "./render"

export interface GenerateQuotePdfInput {
  readonly quote: Quote
  readonly vendorName: string
}

export interface GenerateQuotePdfDeps {
  readonly generateQuoteHtml: (input: {
    readonly quote: Quote
    readonly vendorName: string
    readonly servicesCatalog: string
  }) => Promise<string>
  readonly renderHtmlToPdf: typeof renderHtmlToPdf
  readonly findVendorById: typeof findVendorById
  readonly readServicesCatalog: () => Promise<string>
}

const defaultDeps: GenerateQuotePdfDeps = {
  generateQuoteHtml: async (input) => generateQuoteHtml(input),
  renderHtmlToPdf,
  findVendorById,
  readServicesCatalog: async () => SERVICES_CATALOG,
}

/**
 * Generate a PDF buffer for a Quote.
 *
 * The HTML is generated in the app runtime by an LLM; the PDF render is done by
 * the Apify actor, which fetches the hosted HTML and returns the PDF.
 */
export async function generateQuotePdf(
  input: GenerateQuotePdfInput,
  deps: GenerateQuotePdfDeps = defaultDeps,
): Promise<Buffer> {
  const vendor = await deps.findVendorById(input.quote.vendorId)
  const vendorName = vendor?.name ?? input.vendorName
  const servicesCatalog = await deps.readServicesCatalog()

  const html = await deps.generateQuoteHtml({
    quote: input.quote,
    vendorName,
    servicesCatalog,
  })

  return deps.renderHtmlToPdf({ html, quoteId: input.quote.id })
}
