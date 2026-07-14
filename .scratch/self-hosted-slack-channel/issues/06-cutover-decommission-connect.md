# 06 — Cutover: decommission Connect, install self-owned app, revoke tokens

Triage: ready-for-human
Type: HITL

## Status

`Not started` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

The production cutover from the Vercel Connect-managed app to the self-owned app,
plus removal of the now-dead Connect transport. This is HITL: it requires Slack
app configuration, a production swap, and human verification, and must avoid two
bots posting in the same workspace at once.

Code: delete eve's `slackChannel` wiring, the `withChannelThreadReplies` wrapper,
the `app_mention` path, and `connectSlackCredentials`; the custom `defineChannel`
from slices 02–05 becomes the sole Slack transport. Remove the `@vercel/connect`
Slack usage and the single `SLACK_BOT_TOKEN` reliance. Rewrite or remove the
tests that covered the deleted Connect/wrapper paths
(`tests/unit/slack/{events,eve-channel,eve-thread-replies}.test.ts`).

Operations (in-place swap, one window): point the self-owned app's Event
Subscriptions request URL at `/slack/events`, install it into the **Client
Workspace** via the OAuth flow, re-invite the bot to the channels it must serve,
decommission the Connect connector/app, and **revoke the old Connect bot and
refresh tokens** (they were exposed in conversation). Confirm only one bot
identity is active in the workspace at any moment.

## Acceptance criteria

- [ ] `slackChannel`, `withChannelThreadReplies`, `app_mention` handling, and
      `connectSlackCredentials` are removed; the custom channel is the only Slack
      transport.
- [ ] Tests covering the deleted Connect/wrapper paths are removed or rewritten
      against the new channel; the suite is green.
- [ ] Env is updated: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`,
      `SLACK_REDIRECT_URI`, `SLACK_SIGNING_SECRET` set; Connect-specific config
      removed.
- [ ] The self-owned app's event request URL points at `/slack/events` and is
      installed in the Client Workspace; the bot is re-invited to required
      channels.
- [ ] The Connect connector/app is decommissioned and the old bot + refresh
      tokens are revoked.
- [ ] Verified live: DM, mention, untagged thread continuity, and persona routing
      all work; no double replies during or after the swap.
- [ ] Docs (`docs/deploy-eve-slack.md`, `docs/slack-setup.md`) updated to the
      self-owned topology.

## Blocked by

- 05 — Private channels + group DMs
