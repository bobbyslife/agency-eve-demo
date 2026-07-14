/**
 * Review actions.
 *
 * Handles Propaganda Admin interactions with a review thread:
 *   - Approve: captures the approved client-facing message and moves the
 *     Request to `ApprovedNextStep`.
 *   - Request Edits: moves the Request to `DraftingQuote`, regenerates the
 *     Quote using admin instructions, then returns it to `InternalReview`.
 *   - Send Back for Client Info: moves the Request to `NeedsClientInfo` so
 *     intake can reopen.
 */

import { deliverApprovedMessage } from "../client-messenger/deliver"
import { findBriefByRequestId } from "../intake/brief"
import type { TransitionInput } from "../lifecycle/manager"
import { getRequestById, transition } from "../lifecycle/manager"
import type { QuoteDraft } from "../quote/draft"
import { draftQuote } from "../quote/draft"
import type { CorpusRetrievalResult } from "../quote/retrieve"
import { retrieveCorpus } from "../quote/retrieve"
import { getQuoteById, updateQuote } from "../quote/store"
import { NotFoundError, StaleReviewActionError, ValidationError } from "../shared/errors"
import type {
  Brief,
  Quote,
  QuoteId,
  QuoteTier,
  Request,
  RequestId,
  RequestStatus,
  Vendor,
} from "../shared/types"
import type { ReviewThreadRef } from "../slack/propaganda-messenger"
import { findVendorById } from "../vendors/match"
import type { PublishReviewInput } from "./publisher"
import { publishReview } from "./publisher"

export type ReviewAction =
  | {
      readonly kind: "approve"
      readonly actor: string
      readonly requestId: RequestId
      readonly quoteId: QuoteId
      readonly reviewThread: ReviewThreadRef
    }
  | {
      readonly kind: "addInternalNote"
      readonly actor: string
      readonly requestId: RequestId
      readonly quoteId: QuoteId
      /**
       * Internal note kept on the Quote for the Propaganda team's record. It is
       * never sent to the client.
       */
      readonly note: string
      readonly reviewThread: ReviewThreadRef
    }
  | {
      readonly kind: "requestEdits"
      readonly actor: string
      readonly requestId: RequestId
      readonly quoteId: QuoteId
      readonly instructions: string
      readonly reviewThread: ReviewThreadRef
    }
  | {
      readonly kind: "sendBack"
      readonly actor: string
      readonly requestId: RequestId
      readonly reviewThread: ReviewThreadRef
    }

export interface ReviewActionDeps {
  readonly getRequestById: (requestId: RequestId) => Promise<Request | undefined>
  readonly transition: (input: TransitionInput) => Promise<void>
  readonly deliverApprovedMessage: (input: {
    readonly requestId: RequestId
    readonly quoteId?: QuoteId
  }) => Promise<void>
  readonly getQuoteById: (quoteId: QuoteId) => Promise<Quote>
  readonly findVendorById: (vendorId: Vendor["id"]) => Promise<Vendor | undefined>
  readonly updateQuote: (
    actor: string,
    quoteId: Quote["id"],
    updates: {
      readonly scope?: string
      readonly timeline?: string
      readonly price?: string
      readonly tiers?: readonly QuoteTier[]
      readonly assumptions?: readonly string[]
      readonly uncertainty?: readonly string[]
      readonly internalNote?: string | null
      readonly approvedAt?: Date
      readonly sentAt?: Date
    },
  ) => Promise<void>
  readonly findBriefByRequestId: (requestId: RequestId) => Promise<Brief | undefined>
  readonly retrieveCorpus: (brief: Brief) => Promise<CorpusRetrievalResult>
  readonly draftQuote: (input: {
    readonly vendor: Vendor
    readonly brief: Brief
    readonly corpus: CorpusRetrievalResult
    readonly instructions?: string
  }) => Promise<QuoteDraft>
  readonly publishReview: (input: PublishReviewInput) => Promise<ReviewThreadRef>
}

const defaultDeps: ReviewActionDeps = {
  getRequestById,
  transition,
  deliverApprovedMessage,
  getQuoteById,
  findVendorById,
  updateQuote,
  findBriefByRequestId,
  retrieveCorpus,
  draftQuote,
  publishReview,
}

async function getQuoteOrThrow(
  quoteId: QuoteId,
  getQuoteByIdFn: ReviewActionDeps["getQuoteById"],
): Promise<Quote> {
  return getQuoteByIdFn(quoteId)
}

/**
 * Guard every review action against a stale review message. The buttons live on
 * a posted Slack message that stays clickable forever, so a Request that has
 * already been approved, sent back, or edited can still receive a second click
 * (double-click, slow network, or two admins). Acting then drives an illegal
 * transition out of a non-`InternalReview` state and crashes the handler. Treat
 * that as a no-op the caller can report, not a fault: only act while the Request
 * is genuinely awaiting review.
 */
async function ensureAwaitingReview(
  action: ReviewAction["kind"],
  requestId: RequestId,
  deps: ReviewActionDeps,
): Promise<void> {
  const request = await deps.getRequestById(requestId)
  if (!request) {
    throw new NotFoundError("Request", requestId)
  }
  if (request.status !== "InternalReview") {
    throw new StaleReviewActionError(action, request.status, requestId)
  }
}

async function approveQuote(
  actor: string,
  requestId: RequestId,
  quoteId: QuoteId,
  deps: ReviewActionDeps,
): Promise<void> {
  // No admin check: the review thread lives in the Propaganda Workspace, so
  // anyone Slack lets see and act on the message is, by definition, authorized.
  // Visibility is the permission boundary.

  await ensureAwaitingReview("approve", requestId, deps)

  await deps.transition({
    requestId,
    from: "InternalReview",
    to: "ApprovedNextStep",
    actor,
    note: "Propaganda Admin approved client-facing next step",
  })

  const quote = await getQuoteOrThrow(quoteId, deps.getQuoteById)
  await deps.updateQuote(actor, quote.id, {
    approvedAt: new Date(),
  })

  await deps.deliverApprovedMessage({ requestId, quoteId })
}

async function addInternalNote(
  actor: string,
  requestId: RequestId,
  quoteId: QuoteId,
  note: string,
  deps: ReviewActionDeps,
): Promise<void> {
  // No admin check — see approveQuote: review-thread visibility is the boundary.

  await ensureAwaitingReview("addInternalNote", requestId, deps)

  const quote = await getQuoteOrThrow(quoteId, deps.getQuoteById)

  const trimmed = note.trim()
  const existing = quote.internalNote ?? ""

  // No change → no DB write, no audit noise.
  if (trimmed === existing) {
    return
  }

  await deps.updateQuote(actor, quote.id, {
    internalNote: trimmed.length > 0 ? trimmed : null,
  })
}

async function requestEdits(
  actor: string,
  requestId: RequestId,
  quoteId: QuoteId,
  instructions: string,
  deps: ReviewActionDeps,
): Promise<void> {
  if (instructions.trim().length === 0) {
    throw new ValidationError("instructions", "Edit instructions are required")
  }

  // No admin check — see approveQuote: review-thread visibility is the boundary.

  await ensureAwaitingReview("requestEdits", requestId, deps)

  await deps.transition({
    requestId,
    from: "InternalReview",
    to: "DraftingQuote",
    actor,
    note: `Requesting edits: ${instructions}`,
  })

  const quote = await getQuoteOrThrow(quoteId, deps.getQuoteById)
  const vendor = await deps.findVendorById(quote.vendorId)
  if (!vendor) {
    throw new Error(`No Vendor found for Quote ${quoteId}`)
  }

  const brief = await deps.findBriefByRequestId(requestId)
  if (!brief) {
    throw new Error(`No Brief found for Request ${requestId}`)
  }

  const corpus = await deps.retrieveCorpus(brief)
  // draftQuote regenerates the scope/price and the three client-facing tiers in
  // one pass, so the edited Quote keeps its tiers in sync without a second call.
  const regenerated = await deps.draftQuote({ vendor, brief, corpus, instructions })

  await deps.updateQuote(actor, quote.id, {
    scope: regenerated.scope,
    timeline: regenerated.timeline,
    price: regenerated.price,
    tiers: regenerated.tiers,
    assumptions: regenerated.assumptions,
    uncertainty: regenerated.uncertainty,
  })

  // Always return the Request to InternalReview, even if republishing the review
  // message fails transiently (Slack API down, DB error). Stranding the Request in
  // DraftingQuote would block the admin from retrying and require manual recovery.
  // The regenerated quote is already saved, so the worst case is a missing Slack
  // message — the admin can still act via a fresh review or pipeline command.
  try {
    // Republish the review message so the admin sees the regenerated Quote with
    // fresh action buttons. Pass the corpus we already fetched to avoid a second
    // retrieval round-trip.
    await deps.publishReview({ requestId, brief, corpus })
  } finally {
    await deps.transition({
      requestId,
      from: "DraftingQuote",
      to: "InternalReview",
      actor: "system.quote-agent",
      note: "Quote regenerated from admin instructions",
    })
  }
}

async function sendBackForClientInfo(
  actor: string,
  requestId: RequestId,
  deps: ReviewActionDeps,
): Promise<void> {
  // No admin check — see approveQuote: review-thread visibility is the boundary.

  await ensureAwaitingReview("sendBack", requestId, deps)

  await deps.transition({
    requestId,
    from: "InternalReview",
    to: "NeedsClientInfo",
    actor,
    note: "Propaganda Admin requested more client information",
  })
}

export async function handleReviewAction(
  action: ReviewAction,
  deps: ReviewActionDeps = defaultDeps,
): Promise<{ readonly status: RequestStatus }> {
  switch (action.kind) {
    case "approve":
      await approveQuote(action.actor, action.requestId, action.quoteId, deps)
      return { status: "SentToClient" }

    case "addInternalNote":
      await addInternalNote(action.actor, action.requestId, action.quoteId, action.note, deps)
      return { status: "InternalReview" }

    case "requestEdits":
      await requestEdits(action.actor, action.requestId, action.quoteId, action.instructions, deps)
      return { status: "InternalReview" }

    case "sendBack":
      await sendBackForClientInfo(action.actor, action.requestId, deps)
      return { status: "NeedsClientInfo" }

    default: {
      const _exhaustive: never = action
      throw new Error(`Unhandled review action: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
