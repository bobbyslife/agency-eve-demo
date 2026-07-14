# Client Delivery Flow

This document describes how an approved next-step message travels from the
Propaganda review workflow back to the client thread, and how follow-up
questions are handled.

## Overview

1. A Propaganda Admin approves a Quote. The approval modal is a confirmation
   dialog: the client always receives the standard next-step message with the
   quote page link.
2. The Review action transitions the Request to `ApprovedNextStep` and records
   `approvedAt` on the Quote.
3. The Client Messenger (`src/client-messenger/deliver.ts`) sends the standard
   next-step message to the original client thread.
4. The Request transitions to `SentToClient` and an audit entry is recorded.
5. Any further replies in the client thread are routed to the Client Response
   Agent (or back to Intake Agent if the question implies a scope change).

## Trigger

Delivery is triggered automatically when `handleReviewAction` receives an
`approve` action:

```
src/handlers/review-action.ts
  → src/review/actions.ts:approveQuote
    → transition InternalReview → ApprovedNextStep
    → update Quote with approvedAt
    → deliverApprovedMessage({ requestId })
```

There is no separate background listener or event bus; the approval action
invokes delivery directly so the handoff is synchronous and auditable.

## Delivery module

`src/client-messenger/deliver.ts` exports `deliverApprovedMessage(input, deps?)`.

Steps:

1. Load the Request by id and verify it is in `ApprovedNextStep`.
2. Load the latest Quote for the Request.
3. Generate and host the quote page so the link is ready before it is shared.
4. Build the standard next-step message with the quote page link.
5. Post the message in the original client thread.
6. Mark the Quote as sent by setting `sentAt`.
7. Transition the Request `ApprovedNextStep → SentToClient`.
8. Record `client-message.delivered` in the audit log.

Internal Quote details (scope, timeline, price, assumptions, uncertainty) and
`internalNote` are never sent to the client. The client-facing message is fixed
copy; only the quote page link varies.

## Schema

- `quotes.client_facing_message` — currently unused; retained in the schema for
  backwards compatibility.
- `quotes.internal_note` — optional private admin note, never sent to the client.
  Set via the separate **Internal note** button on the review message.
- `quotes.sent_at` — set by the Client Messenger when delivery completes.

## Follow-up routing

After a Request reaches `SentToClient`, client replies in the same thread are
handled by `src/handlers/thread-reply.ts`:

- If `status === "SentToClient"`, call `routeClientFollowUp`.
- If the status is an intake status (`Mentioned`, `Clarifying`, `Researching`,
  `NeedsClientInfo`), continue with the Intake Agent.
- Other statuses are ignored.

`src/client-messenger/followup.ts`:

- Runs the Client Response Agent.
- If the agent returns `kind: "respond"`, post the response in the client thread.
- If the agent returns `kind: "routeToIntake"`, post a hand-off message,
  transition to `NeedsClientInfo` (if not already there), and run the Intake
  Agent.

## Client Response Agent

`src/agents/client-response-agent/index.ts` exports `runClientResponse`.

The agent only has access to the standard delivery message (the text the client
actually saw). It does not see internal Quote details, the admin's
`internalNote`, or admin discussion. It returns either:

- `respond` with a concise, professional reply.
- `routeToIntake` when the client's question implies a scope change, new
  requirement, budget/timeline change, or when no approved message is available.

## Audit events

- `request.transition` from `ApprovedNextStep` to `SentToClient` (written by the
  lifecycle manager).
- `client-message.delivered` with `quoteId` and `sentAt` (written by the Client
  Messenger).
- `request.transition` to `NeedsClientInfo` for follow-ups routed back to Intake.

## Tests

- `tests/unit/client-messenger/deliver.test.ts` — delivery validation,
  transitions, and audit logging.
- `tests/unit/client-messenger/followup.test.ts` — routing to response or intake.
- `tests/unit/client-messenger/response-agent.test.ts` — response generation
  and intake hand-off signals.
- `tests/unit/handlers/thread-reply.test.ts` — status-based routing.
- `tests/unit/review/actions.test.ts` — approval triggers delivery.
