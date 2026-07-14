# 02 — Verified, deduped webhook handling a DM end-to-end

Triage: ready-for-agent
Type: AFK

## Status

`Done` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

The inbound webhook for the self-owned app, proven end-to-end on the simplest
surface: a direct message. A new custom eve channel (`defineChannel`) exposes
`POST /slack/events`. On each inbound event it: verifies the Slack signature with
our own `SLACK_SIGNING_SECRET`; durably claims the `event_id` so retries and
concurrent cold-start instances process it at most once; parses the event with
the single-stream parser; and for a DM (`message.im`) drives `runChannelIntake`,
replying via the per-workspace token from slice 01.

The route acknowledges Slack with `200` immediately and runs intake under
`waitUntil`; `x-slack-retry-reason: http_timeout` retries are dropped. Bot-authored
messages (`bot_id` set) and subtype events (edits/deletes/joins) are filtered so
the bot never replies to itself and only genuine user DMs advance intake.

Deep modules introduced here: **signature verifier**
(`verifySlackSignature(rawBody, headers, signingSecret)`), **dedup claim**
(`claimEvent(eventId): boolean` over a new `processedSlackEvents` table with a
unique `event_id` constraint, claimed before async processing), and the
**single-stream parser** DM path (`parseSlackEvent(payload, { botUserId })`
returning a `slack.direct_message` domain event; DM thread key = channel id).
This slice stands up the channel composition root that later slices extend.

## Acceptance criteria

- [ ] `POST /slack/events` verifies the Slack v0 signature; an invalid/tampered/
      stale-timestamp request returns 401 and is not processed.
- [ ] Slack's URL-verification `challenge` is answered.
- [ ] `claimEvent(eventId)` returns true on first delivery, false on a duplicate;
      a duplicate delivery produces no second reply.
- [ ] The route returns `200` within Slack's timeout and runs intake under
      `waitUntil`; `http_timeout` retries are dropped.
- [ ] A DM to the bot drives `runChannelIntake` and replies in the DM using the
      workspace's stored token; multi-turn DM continues with no mention.
- [ ] Bot-authored (`bot_id`) and subtype messages are dropped (no self-reply,
      no edit/delete handling).
- [ ] Verification failures, dropped duplicates, and parse rejections are logged.
- [ ] Unit tests — verifier: known-vector HMAC passes, tampered body / bad
      timestamp / wrong secret fail.
- [ ] Behavior tests — dedup: first claim true, duplicate false, distinct ids
      both true (prior art: `tests/unit/lifecycle/manager.test.ts`).
- [ ] Unit tests — parser DM path returns the expected `slack.direct_message`
      event and rejects bot/subtype/missing-field cases. Prior art:
      `tests/unit/slack/router.test.ts`.

## Blocked by

- 01 — Workspace install + token store via OAuth
