# 01 — Workspace install + token store via OAuth

Triage: ready-for-agent
Type: AFK

## Status

`Done` — _(Not started · In progress · In review · Done)_

## Parent

[PRD: Self-hosted Slack channel](../PRD.md) · [ADR-0007](../../../docs/adr/0007-self-host-slack-app-instead-of-vercel-connect.md)

## What to build

The OAuth onboarding path for the self-owned Slack app and the per-workspace
token store it writes to. A workspace administrator hits `GET /slack/install`,
is redirected to Slack's authorize screen with the app's scopes and a `state`
value, approves, and is sent back to `GET /slack/oauth/callback`, which exchanges
the `code` via `oauth.v2.access` and upserts an install record for that
**Client Workspace**.

The install record is keyed by `team_id` and stores `bot_token`, `bot_user_id`,
`scopes`, and `installed_at`. `getSlackTokenForWorkspace(teamId)` resolves the
bot token from this store instead of a single `SLACK_BOT_TOKEN` env var, so
Agency can serve multiple workspaces. Re-installing the same workspace upserts
(replaces) the record.

These routes are hosted by the new custom eve channel (`defineChannel`) in the
`agency-prd` deployment; the webhook route itself arrives in slice 02. Token
exchange uses `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` / `SLACK_REDIRECT_URI`.
Rotation is off — the token is written once and treated as long-lived.

Deep modules: **OAuth install** (`buildInstallUrl(state)`, `completeInstall(code)
→ {teamId, botToken, botUserId, scopes}`) and **token store**
(`saveInstall(record)`, `getInstall(teamId)`), each behind a narrow interface
that hides the Slack API and the DB respectively.

## Acceptance criteria

- [ ] `GET /slack/install` redirects to Slack's authorize URL including the
      configured scopes and a `state` value.
- [ ] `GET /slack/oauth/callback` exchanges `code` via `oauth.v2.access` and
      upserts a `slackInstallations` row (`team_id`, `bot_token`, `bot_user_id`,
      `scopes`, `installed_at`).
- [ ] A failed `oauth.v2.access` surfaces a typed failure and does not write a
      partial row.
- [ ] Re-installing an existing workspace upserts rather than duplicating.
- [ ] `getSlackTokenForWorkspace(teamId)` returns the stored bot token; an
      unknown team returns null/None (no env fallback required).
- [ ] A test `chat.postMessage` using the stored token succeeds against the
      installed workspace.
- [ ] Unit tests: `completeInstall` with a mocked `oauth.v2.access` response
      yields the expected record and a typed error on failure; `buildInstallUrl`
      includes scopes + state. Prior art: `tests/unit/slack/messenger.test.ts`.
- [ ] Store tests: `saveInstall` → `getInstall` round-trips; unknown team null;
      re-install upserts. Prior art: `tests/unit/lifecycle/manager.test.ts`.

## Blocked by

None — can start immediately.
