---
status: accepted
---

# Self-host the Slack app instead of Vercel Connect

Agency's Slack ingestion will move off the Vercel Connect managed connector
(`slack/agency`) to a self-owned, distributable Slack app whose Event
Subscriptions, OAuth flow, and bot tokens we control directly. The managed
connector only subscribes the underlying Slack app to `app_mention` and
`message.im`, and that subscription list is editable only by Connect — so an
untagged in-channel thread reply (`message.channels`) never reaches the
webhook. Thread continuity ("once mentioned, keep replying in that thread
without re-tagging") is therefore impossible on Connect regardless of code, so
we own the app.

## Considered Options

- **Keep Connect, add `message.channels`** — rejected: the connector exposes no
  way to add bot events; the Slack UI is read-only ("manage via the platform
  where you created the app").
- **Dual app (Connect for mentions/DMs + self-owned for channel messages)** —
  rejected: two bot identities in one workspace double-post and split state.
- **Self-owned app, single ingest stream** — chosen. Subscribe to
  `message.channels` / `message.im` / `message.groups` / `message.mpim` only
  (no `app_mention`); detect mentions by matching `<@BOT_USER_ID>` in text, so
  every message is exactly one event and the previous double-reply race is
  structurally impossible.

## Consequences

- We rebuild what Connect brokered: an OAuth install flow
  (`/slack/install` + `/slack/oauth/callback`), a per-workspace bot-token store
  in Postgres, and our own `SLACK_SIGNING_SECRET` webhook verification.
- Tokens are long-lived (rotation off); the store is written once per install.
- Inbound events are deduped by a durable Postgres claim on `event_id`, not the
  former per-instance in-memory set, since serverless cold starts can replay
  events across instances.
- Ingestion is one custom eve `defineChannel`; the former Connect-backed
  Slack channel, thread-reply wrapper, `app_mention` handling, and Connect
  credential helper have been deleted. [ADR-0001](./0001-use-eve-as-primary-agent-runtime.md)
  (eve as runtime) is unaffected — only the Slack transport changes.
- Cutover is an in-place swap (decommission the Connect app, install the new
  app, point its event URL at `/slack/events`) — never both bots in the same
  workspace at once.
