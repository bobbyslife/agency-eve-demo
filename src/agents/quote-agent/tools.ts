/**
 * Quote Agent tools.
 *
 * These functions expose the Quote Agent retrieval and drafting capabilities to
 * Eve agents and HTTP handlers. They wrap the core quote modules so callers do
 * not need to import store internals directly.
 */

import { withLangfuseTrace } from "../../observability/langfuse"
import { draftQuote, type QuoteDraft, type QuoteDrafter } from "../../quote/draft"
import { type CorpusRetrievalResult, retrieveCorpus } from "../../quote/retrieve"
import { type QuoteTriggerDeps, runQuoteDrafting } from "../../quote/trigger"
import type { Brief, QuoteId, RequestId, Vendor } from "../../shared/types"

export interface RetrieveQuoteCorpusInput {
  readonly brief: Brief
  readonly serviceLimit?: number
  readonly pastQuoteLimit?: number
}

/**
 * Retrieve relevant Services and Past Quotes for a confirmed Brief.
 */
export async function retrieveQuoteCorpus(
  input: RetrieveQuoteCorpusInput,
): Promise<CorpusRetrievalResult> {
  return retrieveCorpus(input.brief, {
    ...(input.serviceLimit !== undefined ? { serviceLimit: input.serviceLimit } : {}),
    ...(input.pastQuoteLimit !== undefined ? { pastQuoteLimit: input.pastQuoteLimit } : {}),
  })
}

export interface DraftQuoteFromBriefInput {
  readonly vendor: Vendor
  readonly brief: Brief
  readonly corpus: CorpusRetrievalResult
  readonly drafter?: QuoteDrafter
}

/**
 * Draft an internal Quote from a Brief and retrieved corpus records for a Vendor.
 */
export async function draftQuoteFromBrief(input: DraftQuoteFromBriefInput): Promise<QuoteDraft> {
  return draftQuote(
    { vendor: input.vendor, brief: input.brief, corpus: input.corpus },
    input.drafter,
  )
}

export interface StartQuoteDraftingInput {
  readonly requestId: RequestId
  readonly brief: Brief
  readonly deps?: QuoteTriggerDeps
}

/**
 * Run the full Quote Agent flow for a BriefConfirmed Request.
 *
 * Transitions the Request through `DraftingQuote` to `InternalReview` and
 * returns the created Quote ids, one per matching Vendor.
 */
export async function startQuoteDrafting(
  input: StartQuoteDraftingInput,
): Promise<readonly QuoteId[]> {
  // The pipeline runs in the background, outside any Slack-turn trace, so it
  // gets its own Langfuse trace. The per-vendor `quote-draft` generations nest
  // under it, and `requestId` metadata ties it back to the originating intake.
  return withLangfuseTrace(
    {
      name: "quote-draft-pipeline",
      input: input.brief,
      metadata: { requestId: input.requestId },
      tags: ["quote"],
    },
    () => runQuoteDrafting(input.requestId, input.brief, input.deps),
  )
}
