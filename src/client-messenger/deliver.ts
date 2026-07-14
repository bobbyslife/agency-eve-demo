/**
 * Client Messenger — delivery.
 *
 * Sends the client their next step once a Quote has been approved: a standard,
 * on-brand message that hands over the quote page link. The booking CTA lives on
 * the quote page itself, so the message deliberately does not repeat a booking
 * link — it only invites questions in-thread. This module is the only place that
 * should construct a client-facing Slack post from an approved Quote.
 *
 * The quote travels as a link to its public page (the PDF is retired): the
 * message always carries that link, so the client can never receive the message
 * without the quote. The page is generated and hosted BEFORE the link is posted
 * (mandatory — see `ensureQuotePageHosted`), so we never share a link to a page
 * that isn't ready; if generation fails, delivery aborts loudly rather than
 * shipping a not-ready link.
 *
 * Internal Quote details (line items, assumptions, admin discussion) and the
 * admin's internal approval note are never exposed to the client. The message
 * the client sees is fixed copy; only the quote page link varies.
 */

import { log } from "../audit/logger"
import type { TransitionInput } from "../lifecycle/manager"
import {
  getRequestById as defaultGetRequestById,
  transition as defaultTransition,
} from "../lifecycle/manager"
// PDF rendering/upload is retired — the quote is delivered as a page link.
// import { generateQuotePdf } from "../quote/pdf/generate"
// import { uploadQuotePdf } from "../quote/pdf/upload"
import { ensureQuotePageHosted } from "../quote/page/serve"
import { quotePageUrl } from "../quote/page/url"
import {
  getLatestQuoteForRequest as defaultGetLatestQuoteForRequest,
  getQuoteById,
  updateQuote,
} from "../quote/store"
import { InvalidStateTransitionError, NotFoundError } from "../shared/errors"
import type { Quote, QuoteId, Request, RequestId } from "../shared/types"
import { WorkspaceId } from "../shared/types"
import {
  getSlackTokenForWorkspace as defaultGetSlackTokenForWorkspace,
  postMessage as defaultPostMessage,
} from "../slack/messenger"

export interface DeliverApprovedMessageInput {
  readonly requestId: RequestId
  readonly quoteId?: QuoteId
}

export interface DeliverApprovedMessageDeps {
  readonly getRequestById: (requestId: RequestId) => Promise<Request | undefined>
  readonly getLatestQuoteForRequest: (requestId: RequestId) => Promise<Quote | undefined>
  readonly getQuoteById: (quoteId: QuoteId) => Promise<Quote>
  /**
   * Resolve the bot token for the client's workspace so the post lands as that
   * workspace's install (ADR-0007), mirroring how intake replies route
   * `install.botToken`. Returns `null` when no install is on record, in which
   * case delivery falls back to the env token (legacy/local transport).
   */
  readonly getSlackTokenForWorkspace: (workspaceId: WorkspaceId) => Promise<string | null>
  /**
   * Generate and host the quote page, resolving only once it is ready. Mandatory:
   * the client link is sent only after this succeeds, so the client never gets a
   * link to a page that isn't generated yet. Throws if generation/hosting fails,
   * which aborts delivery.
   */
  readonly ensureQuotePageReady: (quote: Quote) => Promise<string>
  /** Build the absolute public link to a Quote's page. */
  readonly quotePageUrl: (quoteId: string) => string
  readonly postMessage: (input: {
    readonly channelId: string
    readonly text?: string
    readonly threadTs?: string
    readonly token?: string
  }) => Promise<unknown>
  readonly transition: (input: TransitionInput) => Promise<void>
  readonly markQuoteSent: (quoteId: QuoteId, sentAt: Date) => Promise<void>
  readonly logActivity: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
}

/**
 * The standard message a client receives when their quote is approved.
 *
 * The quote travels as a link to its public page, so this copy just frames the
 * handover and hands over that link. The next step — booking a call — lives on
 * the quote page itself as its primary CTA, so we deliberately do NOT repeat a
 * booking link here; we only invite questions in-thread.
 */
export function buildClientApprovalMessage(quoteUrl: string): string {
  return `Thanks for your patience — your quote is ready. Take a look here: ${quoteUrl}\n\nEverything you need is on that page, including how to book a call to walk through it. Any questions, just reply here.`
}

async function defaultMarkQuoteSent(quoteId: QuoteId, sentAt: Date): Promise<void> {
  await updateQuote("system:client-messenger", quoteId, { sentAt })
}

const defaultDeps: DeliverApprovedMessageDeps = {
  getRequestById: defaultGetRequestById,
  getLatestQuoteForRequest: defaultGetLatestQuoteForRequest,
  getQuoteById: getQuoteByIdFromStore,
  getSlackTokenForWorkspace: defaultGetSlackTokenForWorkspace,
  ensureQuotePageReady: (quote) => ensureQuotePageHosted(quote),
  quotePageUrl: (quoteId) => quotePageUrl(quoteId),
  postMessage: (input) => defaultPostMessage(input),
  transition: defaultTransition,
  markQuoteSent: defaultMarkQuoteSent,
  logActivity: log,
}

async function getQuoteByIdFromStore(quoteId: QuoteId): Promise<Quote> {
  return getQuoteById(quoteId)
}

/**
 * Deliver the approved client-facing next-step message.
 *
 * - Validates the Request is in `ApprovedNextStep`.
 * - Loads the latest approved Quote.
 * - Generates and hosts the quote page (mandatory) so its link is ready BEFORE
 *   it is shared; a generation failure aborts delivery rather than posting a
 *   link to a not-ready page.
 * - Posts the standard next-step message with the quote page link to the
 *   original client thread, so the client never sees the message without the
 *   quote link.
 * - Records the send time on the Quote.
 * - Transitions the Request to `SentToClient`.
 * - Writes an audit entry.
 *
 * Throws `NotFoundError` or `InvalidStateTransitionError` when the delivery
 * cannot proceed safely. The post throwing aborts delivery (the request stays in
 * `ApprovedNextStep` and the admin sees a failure notice) rather than advancing
 * a half-sent request.
 */
export async function deliverApprovedMessage(
  input: DeliverApprovedMessageInput,
  deps: DeliverApprovedMessageDeps = defaultDeps,
): Promise<void> {
  const { requestId } = input

  const request = await deps.getRequestById(requestId)
  if (!request) {
    throw new NotFoundError("Request", requestId)
  }

  if (request.status !== "ApprovedNextStep") {
    throw new InvalidStateTransitionError(request.status, "SentToClient", requestId)
  }

  const quote = input.quoteId
    ? await deps.getQuoteById(input.quoteId)
    : await deps.getLatestQuoteForRequest(requestId)
  if (!quote) {
    throw new NotFoundError("Quote", input.quoteId ?? requestId)
  }

  const message = buildClientApprovalMessage(deps.quotePageUrl(quote.id))

  // Generate and host the quote page BEFORE posting — the client must never
  // receive a link to a page that isn't ready. This throws if generation fails,
  // which aborts delivery: nothing is posted, the request stays in
  // ApprovedNextStep, and the admin sees the failure to retry (mirrors the old
  // mandatory-PDF behaviour).
  await deps.ensureQuotePageReady(quote)

  // The client thread lives in the client's own workspace, so the post must use
  // that workspace's install token — not the global env token, which is only
  // valid for a single workspace (or unset under Connect). A null result falls
  // back to the env token for the legacy/local Hono transport.
  const token =
    (await deps.getSlackTokenForWorkspace(WorkspaceId(request.workspaceId))) ?? undefined
  // Omit `token` entirely (rather than passing `undefined`) when no install is
  // resolved, so the downstream env-token fallback applies under
  // exactOptionalPropertyTypes.
  const tokenOption = token ? { token } : {}

  // Post the approved next-step message with the quote page link into the
  // client's thread. The link is part of the message text, so the client can
  // never receive the message without the quote.
  await deps.postMessage({
    channelId: request.channelId,
    threadTs: request.threadId,
    text: message,
    ...tokenOption,
  })

  const sentAt = new Date()
  await deps.markQuoteSent(quote.id, sentAt)

  await deps.transition({
    requestId,
    from: "ApprovedNextStep",
    to: "SentToClient",
    actor: "system:client-messenger",
    note: "Delivered approved client-facing message",
  })

  await deps.logActivity(
    "system:client-messenger",
    "client-message.delivered",
    "request",
    requestId as string,
    {
      quoteId: quote.id,
      sentAt: sentAt.toISOString(),
    },
  )
}
