/**
 * Quote drafting runner (backend, no agent hop).
 *
 * Quote drafting is pure backend work: load the confirmed Brief, retrieve the
 * relevant corpus, and ask the model (via `draftQuote`) for the scope/price and
 * the three client-facing tiers. None of it needs the Eve agent runtime — the
 * model call inside `draftQuote` runs directly in the app runtime, exactly like
 * the Quote PDF's HTML generation already does.
 *
 * Routing this through Eve used to force the Request/Vendor ids to survive an
 * LLM router hop (the model authored the subagent message), which repeatedly
 * dropped or corrupted the 36-char UUIDs and crashed `draft_quote` with Zod
 * errors. Running it here keeps the ids as ordinary typed arguments — per
 * [[client-id-bound-server-side]], an id is never something a model should
 * type — so that whole failure mode is gone.
 */

import { findBriefByRequestId } from "../intake/brief"
import { findResearchNotesByRequestId } from "../research/notes"
import type { RequestId, VendorId } from "../shared/types"
import { findVendorById } from "../vendors/match"
import { draftQuote, type QuoteDraft } from "./draft"
import { retrieveCorpus } from "./retrieve"

/**
 * Draft an internal Quote for a confirmed Brief and a Vendor.
 *
 * Throws when the Brief or Vendor can't be found so the caller fails loudly
 * rather than drafting against missing inputs.
 */
export async function runQuoteDraft(requestId: RequestId, vendorId: VendorId): Promise<QuoteDraft> {
  const brief = await findBriefByRequestId(requestId)
  if (!brief) {
    throw new Error(`No confirmed Brief found for request ${requestId}`)
  }

  const vendor = await findVendorById(vendorId)
  if (!vendor) {
    throw new Error(`No Vendor found for id ${vendorId}`)
  }

  // Corpus (semantic) and Research Notes (external, unverified) enrich the draft
  // in parallel; both are best-effort context layered on the confirmed Brief.
  const [corpus, researchNotes] = await Promise.all([
    retrieveCorpus(brief),
    findResearchNotesByRequestId(requestId),
  ])
  return draftQuote({ vendor, brief, corpus, researchNotes })
}
