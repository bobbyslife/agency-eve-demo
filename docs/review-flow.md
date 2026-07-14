# Internal Review and Admin Approval Flow

Slice E adds the internal review surface that Propaganda Admins use to approve, edit, or send back a drafted Quote before it is delivered to the client.

## When review starts

The `runQuoteDrafting` trigger in `src/quote/trigger.ts` automatically moves a Request through:

1. `BriefConfirmed` → `DraftingQuote`
2. Quote is drafted from Services and Past Quotes.
3. Quote is persisted.
4. `DraftingQuote` → `InternalReview`
5. `publishReview({ requestId, brief })` posts the review thread to the Propaganda Workspace.

So entering `InternalReview` always creates a structured review thread in Slack.

## Review thread content

`src/review/formatter.ts` builds a Slack message with:

- Request and Brief summary.
- Quote scope, timeline, price, assumptions, uncertainties, and any existing
  internal note.
- A Past Quotes comparison block when relevant corpus exists.
- Action buttons:
  - **Approve** — opens a confirmation modal; the client receives the standard
    next-step message with the quote page link.
  - **Internal note** — opens a modal to capture a private admin note on the
    Quote; never sent to the client.
  - **Request Edits** — opens a modal to capture instructions for the Quote Agent.
  - **Send Back for Client Info** — no extra input (native confirm dialog only).

The posted message carries only the buttons; the free-text fields live in modals
(`src/slack/review-modal.ts`) opened on click, not as inline `input` blocks.

After the message is posted, `publishReview` also renders the Quote PDF
(`src/quote/pdf/generate.ts`) and attaches it to the review thread via
`uploadReviewFile`, so admins preview exactly what the client receives on
approval — the same PDF the client gets in `deliverApprovedMessage`. This is
best-effort: the review message is already posted, so a PDF render/upload failure
is caught and logged as the `review.pdf-attach-failed` activity rather than
breaking the Brief → Quote handoff. Because **Request Edits** republishes the
thread, the attached PDF always reflects the latest drafted Quote. The upload uses
the Propaganda Workspace bot token (the review channel lives there), so that
install needs the `files:write` scope.

## Admin actions

Slack delivers button clicks and modal submissions to `POST /slack/interactivity`
(in `agent/channels/slack-self-hosted.ts`), which verifies the Slack v0 signature
and calls `planInteractivity` in `src/handlers/review-action.ts`. The planner is
pure: it resolves the Request from the review thread and decides whether to open a
modal or run a `ReviewAction`. The route then either opens the modal inline (the
`trigger_id` expires in ~3s) or runs the action under `waitUntil` and acks — the
Approve/Request-Edits work (LLM delivery/regeneration) is far slower than Slack's
3s window. The resolved action delegates to `src/review/actions.ts`.

Context needed on modal submit (Request id, Quote id, review thread) is carried
across the round-trip in the modal's `private_metadata`, so the submit handler
never re-queries Slack.

> **Slack app setup:** the app's *Interactivity & Shortcuts* Request URL must be
> set to `https://<host>/slack/interactivity` (prod: `https://propagency.vercel.app/slack/interactivity`).
> Without it, Slack shows "This app is not configured to handle interactive
> responses" and no button works.

### `approve`

- Validates the actor is an admin.
- Transitions `InternalReview` → `ApprovedNextStep`.
- Records `approvedAt` on the Quote.
- Logs an audit entry.
- Triggers delivery of the standard next-step message to the client.

### `addInternalNote`

- Validates the actor is an admin.
- Stores the optional internal note on the Quote (`internal_note`), never sent to
  the client.
- Does not change Request status or trigger delivery.

### `requestEdits`

- Validates the actor is an admin and instructions are non-empty.
- Transitions `InternalReview` → `DraftingQuote`.
- Regenerates the Quote with admin instructions.
- Transitions `DraftingQuote` → `InternalReview`.
- Republishes the review thread.

### `sendBack`

- Validates the actor is an admin.
- Transitions `InternalReview` → `NeedsClientInfo`.
- The Intake Agent will resume the client thread on the next reply.

## Permissions

`src/permissions/admin.ts` resolves admin identity from:

- `PROPAGANDA_ADMIN_USER_IDS` — comma-separated Slack user IDs.
- `PROPAGANDA_ADMIN_USER_GROUP_ID` — a Slack user group whose members are treated as admins (requires `PROPAGANDA_SLACK_BOT_TOKEN`).

`src/permissions/guard.ts` exposes a reusable guard:

```ts
const guard = createPermissionsGuard(resolver)
await guard.requireAdmin(actor)
```

The same guard is used by the Corpus Admin channel (`agent/channels/admin-corpus.ts`) and Memory Admin channel (`agent/channels/admin-memory.ts`).

## Data model

- `quotes.client_facing_message` — currently unused; retained in the schema for
  backwards compatibility.
- `quotes.internal_note` — optional private admin note, never sent to the client.
- `review_threads` — maps a `request_id` to its Propaganda Workspace review thread (`channel_id`, `thread_id`, `message_id`).

See `docs/schema/quotes.md` for Quote table details.

## Environment variables

```bash
# Admin identity
PROPAGANDA_ADMIN_USER_IDS=U123,U456
PROPAGANDA_ADMIN_USER_GROUP_ID=S789
PROPAGANDA_SLACK_BOT_TOKEN=xoxb-...

# Slack delivery
PROPAGANDA_SLACK_CHANNEL_ID=C-review-channel
```

## Tests

- `tests/unit/review/formatter.test.ts`
- `tests/unit/review/publisher.test.ts`
- `tests/unit/review/actions.test.ts`
- `tests/unit/review/permissions.test.ts`
- `tests/unit/handlers/review-action.test.ts`
- `tests/unit/quote/trigger.test.ts` (covers review publication trigger)

## Handoff to Slice F

When `approve` succeeds, the Quote record has `approvedAt` set, an optional
`internal_note`, and the Request is `ApprovedNextStep`. Slice F should:

1. Load the approved Quote.
2. Send the standard next-step message to the original client thread.
3. Transition `ApprovedNextStep` → `SentToClient`.
