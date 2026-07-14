# PRD: Self-hosted Slack channel (DMs, mentions, thread continuity)

Status: ready-for-agent

Related: [ADR-0007 — Self-host the Slack app instead of Vercel Connect](../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## Problem Statement

When a **Client** @mentions Agency in a **Client Workspace** channel, Agency
replies and starts a **Request**, but follow-up messages in that same thread —
sent without re-tagging the bot — get no response. Thread intake stalls after
the first turn, so collecting a **Brief** in a channel is broken. DMs and the
initial mention work; untagged thread continuity does not.

The root cause is not code: the managed Vercel Connect connector (`slack/agency`)
subscribes the underlying Slack app only to `app_mention` and `message.im`. The
`message.channels` event that carries an untagged in-channel reply is never
emitted, and the connector's subscription list is editable only by Connect, not
by us. No change to Agency's code can make that event arrive on the Connect
transport.

## Solution

Replace the Connect-managed Slack transport with a **self-owned, distributable
Slack app** whose Event Subscriptions, OAuth flow, and bot tokens Agency
controls directly. Agency ingests messages as a single stream of `message.*`
events (no `app_mention`), detects mentions itself by matching the workspace's
bot user id in the message text, and routes every relevant message — first
mention, untagged thread reply, or DM — through the same intake orchestrator.
Once a mention has started a Request on a thread, any participant's later
message in that thread continues the Request without re-tagging, until the
Request reaches a terminal lifecycle state.

From a Client's perspective: mention Agency to start; everyone in the thread can
keep talking to it normally; DMs work turn-by-turn. From Propaganda's
perspective: the bot keeps working in the internal review channel exactly as
before.

## User Stories

1. As a **Client**, I want to @mention Agency in a public channel, so that I can start a new **Request** without leaving Slack.
2. As a **Client**, I want Agency to reply in a thread under my mention, so that the conversation stays scoped to my request.
3. As a **Client**, I want to reply in that thread *without* re-tagging Agency, so that answering its questions feels like a normal conversation.
4. As a **Client teammate** who didn't start the Request, I want my messages in the active thread to be heard by Agency, so that I can add detail to a colleague's request.
5. As a **Client**, I want Agency to keep responding in the thread until the **Brief** is complete, so that I'm never left wondering if it's still listening.
6. As a **Client**, I want to DM Agency and have every message advance the conversation, so that I can build a **Request** privately turn-by-turn with no mentions.
7. As a **Client** working in a private channel, I want Agency to behave the same as in a public channel, so that sensitive requests don't need a public space.
8. As a **Client** in a group DM with Agency and colleagues, I want Agency to participate, so that small groups can brief it together.
9. As a **Client**, I want Agency to ignore unrelated channel chatter when no Request is active, so that it only speaks when mentioned or when continuing a known thread.
10. As a **Client**, I want Agency to not reply to its own messages, so that it never talks to itself in a loop.
11. As a **Propaganda Admin**, I want mentions in the review channel to use the internal persona, so that operational **Brief**/**Quote** language is preserved.
12. As a **Propaganda Admin**, I want existing review-thread behavior unchanged, so that the transport swap is invisible to internal users.
13. As a workspace administrator, I want to install Agency into my **Client Workspace** via an OAuth "Add to Slack" flow, so that onboarding a new workspace doesn't require Propaganda engineering.
14. As a workspace administrator, I want each workspace's bot token stored and used independently, so that Agency can serve multiple **Client Workspaces** at once.
15. As Propaganda, I want a single distributable Slack app rather than a managed connector, so that we control which events and scopes the app uses.
16. As Propaganda, I want a Client to be able to re-install / re-authorize, so that scope changes or revoked installs can be recovered.
17. As Agency, I want every inbound Slack event verified by signature before processing, so that the webhook can't be spoofed.
18. As Agency, I want duplicate event deliveries (Slack retries, at-least-once, concurrent cold-start instances) to be processed at most once, so that a Client never gets a doubled reply.
19. As Agency, I want a message that both mentions the bot and lives in a thread to produce exactly one reply, so that mentions inside threads don't double-fire.
20. As Agency, I want to drop message edits, deletions, joins, and other subtype events, so that only genuine user messages drive intake.
21. As Agency, I want to acknowledge Slack within its timeout and process asynchronously, so that Slack doesn't retry on slow cold starts.
22. As Agency, I want a Request anchored on the thread root so that continuity lookups always resolve, so that follow-ups attach to the right Request.
23. As a **Client** whose Request has been sent to the **Client** (terminal state), I want further thread messages to route to the client follow-up path rather than re-running intake, so that post-send replies are handled correctly.
24. As Propaganda, I want the cutover from the Connect app to the self-owned app to avoid two bots posting in one workspace at once, so that the switch doesn't double-reply.
25. As an on-call engineer, I want webhook verification failures, dropped duplicates, and parse rejections logged, so that a misconfigured deploy is diagnosable.
26. As a developer, I want the event parser to be a pure function I can unit-test, so that mention/DM/thread-reply derivation is verifiable without Slack.

## Implementation Decisions

### Transport & app ownership
- Stand up a **self-owned, distributable Slack app**; stop using the
  `connectSlackCredentials` / Vercel Connect transport for Slack. (See ADR-0007.)
- Ingestion is a **single custom eve channel** built with `defineChannel`,
  replacing eve's `slackChannel`, the `withChannelThreadReplies` wrapper, and the
  `app_mention` path. The channel hosts three routes in the same `agency-prd`
  deployment: `GET /slack/install`, `GET /slack/oauth/callback`, `POST /slack/events`.

### Event model (single stream)
- Subscribe the app to `message.channels`, `message.im`, `message.groups`,
  `message.mpim` **only** — **no `app_mention`**.
- Detect a mention by looking up the workspace's stored `bot_user_id` and testing
  the inbound message text for `<@BOT_USER_ID>`. One event per message makes the
  prior double-reply race structurally impossible.
- Bot scopes in the app manifest: `channels:history`, `im:history`,
  `groups:history`, `mpim:history`, `chat:write`, `im:write`. (No
  `app_mentions:read`.)

### Parser module (#1, deep, pure)
- Adapt `parseSlackEvent` to take the workspace `botUserId` and return a
  `SlackDomainEvent | null`. Kind derivation:
  - text contains `<@botUserId>` → `slack.mention`
  - `channel_type === "im"` → `slack.direct_message`
  - otherwise (`channels`/`groups`/`mpim` message) → `slack.thread.reply`
- Reject: bot-authored messages (`bot_id` set), any non-empty `subtype` (edits,
  deletes, joins), and messages missing channel/ts/user. Thread root = `thread_ts`
  when present else `ts`; DM thread key = channel id (unchanged from today).

### Activation & continuity rules
- A channel message starts a Request **only** when it mentions the bot and no
  Request exists for that thread; an untagged channel message with no existing
  Request thread is ignored.
- Once a Request exists on a thread, **any** non-bot message in that thread
  advances intake (any participant), until the Request reaches a terminal
  lifecycle state, after which messages route to the existing client follow-up
  path. DMs always advance, mention not required.

### OAuth install & token store (#2, #3, deep)
- `GET /slack/install` redirects to Slack's authorize URL with the configured
  scopes and a `state` value; `GET /slack/oauth/callback` exchanges `code` via
  `oauth.v2.access` and upserts the install.
- New `slackInstallations` table keyed by `team_id`, storing `bot_token`,
  `bot_user_id`, `scopes`, `installed_at`. Tokens are **long-lived (rotation
  off)** — written once per install.
- `getSlackTokenForWorkspace(teamId)` reads `bot_token` from this store instead
  of the single `SLACK_BOT_TOKEN` env var. The outbound messenger and the
  channel's reply transport both resolve tokens this way.

### Verification & idempotency (#5, #4, deep)
- `verifySlackSignature(rawBody, headers, signingSecret)` performs the standard
  Slack v0 HMAC check using our own `SLACK_SIGNING_SECRET`. Unverified requests
  return 401.
- New `processedSlackEvents` table with a unique constraint on `event_id`.
  `claimEvent(eventId)` inserts and returns `true` on success, `false` on
  conflict (duplicate). The claim happens **before** async processing so
  concurrent retries can't both proceed.
- The route verifies, claims, then acknowledges Slack with `200` immediately and
  runs intake under `waitUntil`. Continue dropping `x-slack-retry-reason:
  http_timeout` retries.

### Env / config
- New: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`,
  `SLACK_SIGNING_SECRET`. Remove reliance on `connectSlackCredentials`; the single
  `SLACK_BOT_TOKEN` is superseded by the per-workspace store.
- Persona routing (`resolveIntakeMode` reading `PROPAGANDA_REVIEW_CHANNEL_ID`) is
  unchanged.

### Cutover
- **In-place swap.** In one window: decommission the Connect app, install the
  self-owned app into the **Client Workspace**, point its Event Subscriptions
  request URL at `/slack/events`, and re-invite the bot to channels. Never run
  both bots in the same workspace simultaneously.

## Testing Decisions

Good tests here assert **external behavior** through each module's narrow
interface — given an inbound payload / token / event id, assert the returned
domain event, token, or claim result — never internal call sequences or private
state. Slack network calls are mocked at the module boundary.

Modules to be tested (all five deep modules):

- **Parser (#1)** — table-driven cases over `parseSlackEvent`: mention via
  `<@botUserId>` in `channels`/`groups`/`mpim`; DM via `im`; untagged thread
  reply; bot-self rejection; subtype rejection; missing-field rejection; thread
  root vs DM key derivation. Prior art: `tests/unit/slack/router.test.ts`.
- **Dedup claim (#4)** — first `claimEvent(id)` returns `true`, a second with the
  same id returns `false`; distinct ids both succeed. Prior art:
  `tests/unit/lifecycle/manager.test.ts` (store-backed behavior tests).
- **OAuth install (#3)** — `completeInstall(code)` with a mocked `oauth.v2.access`
  response yields `{teamId, botToken, botUserId, scopes}`; error response surfaces
  a typed failure. `buildInstallUrl` includes scopes + state.
- **Token store (#2)** — `saveInstall` then `getInstall(teamId)` round-trips;
  unknown team returns null; re-install upserts. Prior art:
  `tests/unit/slack/messenger.test.ts` + lifecycle store tests.
- **Signature verifier (#5)** — known-vector HMAC passes; tampered body / bad
  timestamp / wrong secret fail.

The composition root (#6 custom channel) is exercised indirectly through the
above; no dedicated unit test for the glue. Existing
`tests/unit/slack/{events,eve-channel,eve-thread-replies}.test.ts` covering the
deleted Connect/wrapper paths are removed or rewritten against the new channel.

## Out of Scope

- Token rotation / refresh-token handling (rotation is off; revisit later).
- A test/staging-workspace rollout (cutover is an in-place swap).
- Changes to the intake state machine, persona logic, Brief/Quote flows, or the
  review experience — only the Slack transport changes.
- The legacy local Hono server (`src/slack/events.ts`) as a production path; it
  remains for local testing only.
- Multi-workspace UI/admin for managing installs beyond the OAuth flow itself.
- Socket Mode (HTTP events only).

## Further Notes

- **Security:** the bot/refresh tokens from the old Connect app were exposed in
  conversation and must be revoked when that app is decommissioned.
- The `clientWorkspaces` table already models a Client's Slack workspace; decide
  during implementation whether `slackInstallations` is a new table or columns on
  `clientWorkspaces` — the token store interface (`getInstall`/`saveInstall`)
  should hide that choice.
- Mention detection needs the per-workspace `bot_user_id`; it is captured at
  install time from the `oauth.v2.access` response and read back from the store on
  every inbound event.
- `chat:write.public` is intentionally omitted — the bot replies only in
  conversations it's a member of; add it only if posting to un-joined public
  channels becomes a requirement.
