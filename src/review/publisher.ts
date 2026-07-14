/**
 * Review Publisher.
 *
 * Posts a structured internal review message to the Propaganda Workspace when
 * a Quote is drafted, and stores the mapping between the review thread and the
 * Request so admin actions can be routed correctly.
 */

import type { KnownBlock } from "@slack/types"
import { log } from "../audit/logger"
import { findClientNameByRequestId, findRequesterByRequestId } from "../clients/lookup"
// PDF rendering is retired: admins now preview the client-facing proposal via
// the quote page link in the review message (warmed below), not an attached PDF.
// import { generateQuotePdf } from "../quote/pdf/generate"
import { warmQuotePage } from "../quote/page/serve"
import type { CorpusRetrievalResult } from "../quote/retrieve"
import { retrieveCorpus } from "../quote/retrieve"
import { getQuotesForRequest } from "../quote/store"
import { NotFoundError } from "../shared/errors"
import type { Brief, Quote, RequestId } from "../shared/types"
import type { ReviewThreadRef } from "../slack/propaganda-messenger"
import { sendReviewMessage } from "../slack/propaganda-messenger"
import { formatReviewBlocks } from "./formatter"
import type { ReviewThreadCoords } from "./store"
import { saveReviewThread } from "./store"

export interface PublishReviewInput {
  readonly requestId: RequestId
  readonly brief: Brief
  /**
   * Optional pre-fetched corpus. When supplied, the publisher skips its own
   * retrieval pass and uses this value instead, avoiding duplicate work when
   * the caller has already fetched the corpus for quote drafting.
   */
  readonly corpus?: CorpusRetrievalResult
}

export interface ReviewPublisherDeps {
  readonly getQuotesForRequest: (requestId: RequestId) => Promise<readonly Quote[]>
  readonly retrieveCorpus: (brief: Brief) => Promise<CorpusRetrievalResult>
  /** Human-readable Client (company) name for the review header. */
  readonly resolveClientName: (requestId: RequestId) => Promise<string | undefined>
  /** Human-readable name of the person who opened the Request. */
  readonly resolveRequester: (requestId: RequestId) => Promise<string | undefined>
  readonly sendReviewMessage: (blocks: readonly KnownBlock[]) => Promise<ReviewThreadRef>
  readonly saveReviewThread: (requestId: RequestId, coords: ReviewThreadCoords) => Promise<void>
  /** Pre-generate and host the client-facing quote page so the admin's first click is instant. */
  readonly warmQuotePage: (quote: Quote) => Promise<void>
  readonly logActivity: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
}

const defaultDeps: ReviewPublisherDeps = {
  getQuotesForRequest,
  retrieveCorpus,
  resolveClientName: findClientNameByRequestId,
  resolveRequester: findRequesterByRequestId,
  sendReviewMessage,
  saveReviewThread,
  warmQuotePage: (quote) => warmQuotePage(quote),
  logActivity: log,
}

/**
 * Publish the internal review thread for a Request that has reached
 * `InternalReview`.
 */
export async function publishReview(
  input: PublishReviewInput,
  deps: ReviewPublisherDeps = defaultDeps,
): Promise<ReviewThreadRef> {
  const quotes = await deps.getQuotesForRequest(input.requestId)
  if (quotes.length === 0) {
    throw new NotFoundError("Quote", input.requestId)
  }

  // Generate and host the client-facing quote page BEFORE posting the review
  // message, so the page link in that message is ready the instant an admin
  // clicks it — we never share a link to a page that isn't generated yet. This
  // is an LLM call, but the whole Brief → Quote handoff already runs in the
  // background, so the extra latency only delays when the review appears.
  // Best-effort: a generation failure is logged inside warmQuotePage (never
  // thrown) and the route still serves a fallback, so it can't break the handoff.
  const quote = quotes[quotes.length - 1]
  if (quote) {
    await deps.warmQuotePage(quote)
  }

  const [corpus, clientName, requester] = await Promise.all([
    input.corpus ? Promise.resolve(input.corpus) : deps.retrieveCorpus(input.brief),
    deps.resolveClientName(input.requestId),
    deps.resolveRequester(input.requestId),
  ])
  const blocks = formatReviewBlocks({
    requestId: input.requestId,
    clientName: clientName ?? "Unknown client",
    requester: requester ?? "Unknown requester",
    brief: input.brief,
    quotes,
    corpus,
  })

  const reviewThread = await deps.sendReviewMessage(blocks)

  await deps.saveReviewThread(input.requestId, {
    channelId: reviewThread.channelId,
    threadId: reviewThread.threadId,
    messageId: reviewThread.messageId,
  })

  return reviewThread
}
