# 04 — Untagged thread continuity until terminal

Triage: ready-for-agent
Type: AFK

## Status

`Done` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

The core thread-continuity behavior: once a mention has started a Request on a
thread, any participant's later message in that thread continues the Request
without re-tagging the bot. An untagged `message.channels` reply whose
`thread_ts` resolves to an existing Request drives `runChannelIntake`; messages
from teammates who did not start the Request are included. This continues until
the Request reaches a terminal lifecycle state, after which further thread
messages route to the existing client follow-up path instead of re-running
intake.

The parser classifies an untagged channel message in a thread as
`slack.thread.reply`; `runChannelIntake`'s existing rule (a thread reply with no
matching Request is dropped) preserves the "ignore unrelated channel chatter"
behavior. Bot-authored and subtype messages remain filtered so the thread never
loops on the bot's own posts.

## Acceptance criteria

- [ ] An untagged reply in a thread with an active Request continues intake and
      Agency responds in-thread.
- [ ] A message from a different participant in that thread also continues the
      Request.
- [ ] An untagged reply in a thread with no Request is ignored.
- [ ] When the Request is in a terminal state (e.g. sent to the Client),
      subsequent thread messages route to the client follow-up path, not intake.
- [ ] The bot does not respond to its own messages within the thread.
- [ ] Unit tests cover: untagged thread reply → `slack.thread.reply`;
      no-matching-Request drop; terminal-state routing decision. Prior art:
      `tests/unit/slack/router.test.ts`, `tests/unit/handlers/thread-reply.test.ts`.

## Blocked by

- 03 — Channel mention starts a Request, replies in-thread
