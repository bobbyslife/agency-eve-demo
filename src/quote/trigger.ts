/**
 * Quote drafting trigger.
 *
 * Runs when a Request reaches `BriefConfirmed`. Propaganda quotes its own work
 * (there is no external vendor pool), so this drafts a single Quote against the
 * Propaganda house vendor: it transitions the Request to `DraftingQuote`, drafts
 * the Quote from the Brief and corpus, stores it, moves the Request to
 * `InternalReview`, and posts the Brief + Quote to the admin review channel.
 */

import { transition } from "../lifecycle/manager"
import type { PublishReviewInput } from "../review/publisher"
import { publishReview } from "../review/publisher"
import type { Brief, QuoteId, RequestId } from "../shared/types"
import type { ReviewThreadRef } from "../slack/propaganda-messenger"
import { ensureHouseVendor } from "../vendors/house"
import { runQuoteDraft } from "./draft-runner"
import { saveQuote } from "./store"

export interface QuoteTriggerDeps {
  readonly transition: typeof transition
  readonly ensureHouseVendor: typeof ensureHouseVendor
  readonly runQuoteDraft: typeof runQuoteDraft
  readonly saveQuote: typeof saveQuote
  readonly publishReview: (input: PublishReviewInput) => Promise<ReviewThreadRef>
}

const defaultDeps: QuoteTriggerDeps = {
  transition,
  ensureHouseVendor,
  runQuoteDraft,
  saveQuote,
  publishReview,
}

/**
 * Run the Quote Agent for a confirmed Brief.
 *
 * - Moves Request from `BriefConfirmed` to `DraftingQuote`.
 * - Drafts one internal Quote with Propaganda as the agency (house vendor).
 * - Persists the Quote linked to the Request.
 * - Moves Request to `InternalReview`.
 * - Posts the Brief + Quote to the admin review channel for approve / edit.
 *
 * Quotes are internal-only and not visible to the client.
 */
export async function runQuoteDrafting(
  requestId: RequestId,
  brief: Brief,
  deps: QuoteTriggerDeps = defaultDeps,
): Promise<readonly QuoteId[]> {
  await deps.transition({
    requestId,
    from: "BriefConfirmed",
    to: "DraftingQuote",
    actor: "system.quote-agent",
    note: "Starting quote drafting from confirmed Brief",
  })

  // Seed before drafting: runQuoteDraft loads the vendor by id, so the house
  // vendor row must exist before it reads it.
  const vendor = await deps.ensureHouseVendor()

  // runQuoteDraft drafts the scope/price AND the three client-facing tiers
  // (Comprehensive → Essential) in one pass; the tiers carry only the work and
  // price, while assumptions/uncertainty stay internal for the admin review.
  const draft = await deps.runQuoteDraft(requestId, vendor.id)

  const quoteId = await deps.saveQuote({
    requestId,
    // Use the server-resolved house vendor id directly ([[client-id-bound-server-side]]).
    vendorId: vendor.id,
    scope: draft.scope,
    timeline: draft.timeline,
    price: draft.price,
    tiers: draft.tiers,
    assumptions: draft.assumptions,
    uncertainty: draft.uncertainty,
  })

  await deps.transition({
    requestId,
    from: "DraftingQuote",
    to: "InternalReview",
    actor: "system.quote-agent",
    note: "Quote drafted, awaiting Propaganda Admin review",
  })

  await deps.publishReview({ requestId, brief })

  return [quoteId]
}
