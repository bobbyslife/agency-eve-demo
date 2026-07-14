# 03 — Channel mention starts a Request, replies in-thread

Triage: ready-for-agent
Type: AFK

## Status

`Done` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

Public-channel mention handling, single-stream. The app subscribes to
`message.channels` only (no `app_mention`). The parser detects a mention by
looking up the workspace's stored `bot_user_id` and testing the inbound text for
`<@BOT_USER_ID>`. A channel message that mentions the bot and has no existing
**Request** for its thread starts a Request anchored on the thread root, and
Agency replies in that thread. Persona routing is unchanged: a mention in
`PROPAGANDA_REVIEW_CHANNEL_ID` uses the internal persona, elsewhere the client
persona.

A channel message that does **not** mention the bot and is not part of an
existing Request thread is ignored (continuity for existing threads arrives in
slice 04). Because mentions are derived from the single `message.*` stream rather
than a separate `app_mention` event, a message that both mentions the bot and
sits in a thread produces exactly one reply.

Deep module extended: the **single-stream parser** mention path — kind
derivation returns `slack.mention` when the text contains `<@botUserId>`, else
falls through to DM/thread-reply. Thread root = `thread_ts` when present else
`ts`.

## Acceptance criteria

- [ ] An `@mention` in a public channel starts a Request anchored on the thread
      root and Agency replies in a thread under the mention.
- [ ] The parser classifies a message as `slack.mention` iff the text contains
      `<@botUserId>` for the workspace's stored bot user id.
- [ ] A non-mention channel message with no existing Request thread is ignored.
- [ ] A mention inside an existing thread produces exactly one reply (no
      double-fire).
- [ ] Persona routing is preserved: review-channel mention → internal persona;
      elsewhere → client persona.
- [ ] The `requests` row is keyed so later untagged replies in the same thread
      will resolve to it.
- [ ] Unit tests cover mention detection across channel messages, the
      no-existing-Request ignore path, and thread-root derivation. Prior art:
      `tests/unit/slack/router.test.ts`.

## Blocked by

- 02 — Verified, deduped webhook handling a DM end-to-end
