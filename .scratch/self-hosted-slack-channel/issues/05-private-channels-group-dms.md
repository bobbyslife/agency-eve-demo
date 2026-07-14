# 05 — Private channels + group DMs

Triage: ready-for-agent
Type: AFK

## Status

`Done` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

Extend the same mention + thread-continuity behavior to private channels and
group DMs. Add `message.groups` and `message.mpim` to the app's event
subscriptions and `groups:history` + `mpim:history` to its scopes. The
single-stream parser already keys on `message` events and `channel_type`; verify
it derives `slack.mention` / `slack.thread.reply` for `groups` and `mpim` the
same way it does for public channels, so activation and continuity rules carry
over unchanged.

This is a thin slice — no new modules, just additional event types flowing
through the existing parser and channel composition root.

## Acceptance criteria

- [ ] App manifest subscribes to `message.groups` and `message.mpim` with
      `groups:history` and `mpim:history` scopes.
- [ ] A mention in a private channel starts a Request and replies in-thread; an
      untagged reply continues it (same as public channels).
- [ ] A mention in a group DM starts a Request and replies in-thread; untagged
      replies continue it.
- [ ] Bot-self and subtype filtering applies across `groups` and `mpim`.
- [ ] Unit tests extend the parser cases to cover `groups` and `mpim` mention and
      thread-reply derivation. Prior art: `tests/unit/slack/router.test.ts`.

## Blocked by

- 04 — Untagged thread continuity until terminal
