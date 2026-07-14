/**
 * Request lifecycle transition graph.
 *
 * This file owns the only allowed direct transitions between Request statuses.
 * The graph is intentionally restrictive: every state change must be explicit,
 * auditable, and reversible only through the paths defined here.
 *
 * Valid transition graph:
 *
 *   Mentioned
 *      │
 *      ├─→ Researching
 *      ├─→ Clarifying
 *      └─→ Closed
 *
 *   Researching
 *      │
 *      ├─→ Clarifying
 *      ├─→ NeedsClientInfo
 *      └─→ Closed
 *
 *   Clarifying
 *      │
 *      ├─→ Researching   (intake agent requests a mid-clarification Research Pass)
 *      ├─→ BriefConfirmed
 *      ├─→ NeedsClientInfo
 *      └─→ Closed
 *
 *   BriefConfirmed
 *      │
 *      ├─→ DraftingQuote
 *      ├─→ NeedsClientInfo
 *      └─→ Closed
 *
 *   DraftingQuote
 *      │
 *      ├─→ InternalReview
 *      ├─→ NeedsClientInfo
 *      └─→ Closed
 *
 *   InternalReview
 *      │
 *      ├─→ ApprovedNextStep
 *      ├─→ NeedsClientInfo
 *      ├─→ DraftingQuote   (request edits)
 *      └─→ Closed
 *
 *   NeedsClientInfo
 *      │
 *      ├─→ Clarifying
 *      └─→ Closed
 *
 *   ApprovedNextStep
 *      │
 *      ├─→ SentToClient
 *      └─→ Closed
 *
 *   SentToClient
 *      │
 *      └─→ Closed
 *
 *   Closed
 *      │
 *      └─→ (terminal, no outbound transitions)
 *
 * A transition from a status to itself is always considered valid so that
 * callers can safely "re-apply" a state without corrupting history. The
 * lifecycle manager short-circuits these no-op transitions before writing
 * duplicate audit entries.
 */

import type { RequestStatus } from "../shared/types"

/**
 * Allowed direct successors for each Request status.
 *
 * Keep this the single source of truth for the lifecycle graph. Any new
 * shortcut or back-edge must be added here and covered by tests.
 */
export const ALLOWED_TRANSITIONS: Record<RequestStatus, readonly RequestStatus[]> = {
  Mentioned: ["Researching", "Clarifying", "Closed"],
  Researching: ["Clarifying", "NeedsClientInfo", "Closed"],
  Clarifying: ["Researching", "BriefConfirmed", "NeedsClientInfo", "Closed"],
  BriefConfirmed: ["DraftingQuote", "NeedsClientInfo", "Closed"],
  DraftingQuote: ["InternalReview", "NeedsClientInfo", "Closed"],
  InternalReview: ["ApprovedNextStep", "NeedsClientInfo", "DraftingQuote", "Closed"],
  NeedsClientInfo: ["Clarifying", "Closed"],
  ApprovedNextStep: ["SentToClient", "Closed"],
  SentToClient: ["Closed"],
  Closed: [],
}

/**
 * Returns true if `to` is a valid direct successor of `from`.
 *
 * A transition to the same status is always allowed and is treated as a
 * no-op by the lifecycle manager.
 */
export function isValidTransition(from: RequestStatus, to: RequestStatus): boolean {
  if (from === to) {
    return true
  }
  return ALLOWED_TRANSITIONS[from].includes(to)
}
