# Deploying the Slack agent on Vercel (self-hosted Slack app)

This is the **production** path for Slack-driven intake. It runs inside the
deployed eve agent (`agency-prd`) using Agency's self-owned Slack app. Slack
events, OAuth, and bot tokens are handled by the self-hosted channel rather than
Vercel Connect.

It is distinct from [`slack-setup.md`](./slack-setup.md), which describes the
self-hosted Hono server (`src/slack/events.ts`) used for **local** testing.

## Architecture

```
Client Workspace / Propaganda Workspace
   │  app_home_opened / message.im / message.channels / message.groups / message.mpim
   ▼
Self-owned Slack app  ──▶  /slack/events
   ▼
agent/channels/slack-self-hosted.ts
   │  single-stream message routing
   ▼
src/slack/eve-channel.ts  → runChannelIntake()
   ▼
src/intake/agent.ts  → runIntake()   (same state machine as local)
```

The channel verifies Slack signatures, claims each `event_id` durably, resolves
the workspace bot token from the OAuth install store, and posts replies through
the Slack Web API. `resolveIntakeMode` reads the Slack channel id: a mention in
`PROPAGANDA_REVIEW_CHANNEL_ID` → `internal` persona, everywhere else → `client`.

**Surface behavior**

- **Agent messaging experience** (`features.agent_view`): Slack shows Agency as
  an AI app in the Messages tab. The `app_home_opened` event with `tab:
  "messages"` seeds suggested prompts through Slack's assistant API; it does not
  start a Request by itself.
- **DMs** (`message.im`): every user message is delivered, so multi-turn Brief
  collection flows naturally with no re-mentioning. Replies stream through
  Slack's `chat.startStream` / `chat.appendStream` / `chat.stopStream` APIs and
  then receive 👍 / 👎 feedback buttons on the final message.
- **Channels** (`message.channels` / `message.groups` / `message.mpim`): a
  message containing the bot mention starts the Request. Later user replies in
  that same thread continue the Request without re-mentioning the bot. Channel
  replies stay as normal `chat.postMessage` thread replies, also with 👍 / 👎
  feedback buttons. Plain channel thread replies are ignored unless they match an
  existing Request thread.

## Vercel Connect path (retired)

The previous production path used `eve channels add slack`, the `slack/agency`
Vercel Connect connector, and the Connect package. That path is deprecated and
the Connect channel code has been removed. Do not provision or deploy the
Connect Slack channel for new work.

If you need to audit old project state, inspect Vercel Connect directly, but do
not reattach it to `agency-prd`:

To re-inspect:

```bash
FF_CONNECT_ENABLED=1 vercel connect list --all-projects
```

> `FF_CONNECT_ENABLED=1` is required — `vercel connect` is feature-flagged in
> the CLI. The CLI must be **≥ 54** (the connector commands do not exist in 50.x).

## Slack app scopes

The self-owned Slack app needs these bot scopes for all supported surfaces:

- `assistant:write` — suggested prompts in the Agent messaging experience
- `chat:write` — post replies
- `channels:history` — receive channel thread messages and read thread context
- `groups:history` — receive private-channel messages
- `im:history` — receive DMs (`message.im`)
- `im:write` — open/post DMs
- `mpim:history` — receive group-DM messages
- `reactions:write` — acknowledge processed messages

`app_home_opened`, `message.im`, `message.channels`, `message.groups`, and
`message.mpim` must be added under Event Subscriptions, or the corresponding
surfaces never arrive. `app_home_opened` is required for the Agent messaging
experience's suggested prompts; the `message.*` events still carry actual user
messages.

## Environment variables (Vercel project settings)

Set on `agency-prd` (not in source):

| Variable | Why |
| --- | --- |
| `DATABASE_URL` | Requests, briefs, audit log |
| `PROPAGANDA_REVIEW_CHANNEL_ID` | Channel id that flips intake to the `internal` persona |
| `PROPAGANDA_WORKSPACE_ID` | Propaganda workspace |
| `SLACK_CLIENT_ID` | OAuth install flow |
| `SLACK_CLIENT_SECRET` | OAuth code exchange |
| `SLACK_REDIRECT_URI` | Slack OAuth callback URL |
| `SLACK_SIGNING_SECRET` | Slack event signature verification |
| `INTAKE_MODEL` *(optional)* | Defaults to `claude-opus-4-8` |
| A model credential | Vercel AI Gateway via project OIDC (no key), or `AI_GATEWAY_API_KEY`, or `ANTHROPIC_API_KEY` |

**Do not set in production:**

- `AGENCY_INTAKE_MODE` — this is a **local dev override** only. Leaving it unset
  lets `resolveIntakeMode` decide per-channel. Setting it pins every message to
  one persona.
- `SLACK_BOT_TOKEN` — production resolves bot tokens from the OAuth install
  store. Keep this unset unless exercising a legacy local path that explicitly
  requires a single workspace token.

## Deploy

```bash
VERCEL_USE_EXPERIMENTAL_FRAMEWORKS=1 vercel deploy --prod
```

- `VERCEL_USE_EXPERIMENTAL_FRAMEWORKS=1` lets the CLI recognize eve as a
  framework during the build.
- A `.vercelignore` keeps the source upload under Vercel's 15,000-file limit
  (this repo's `.eve/`, `node_modules/`, `.workflow-data/`, etc. would blow past
  it). If a deploy still fails with *"`files` should NOT have more than 15000
  items"*, add the offending directory to `.vercelignore` or deploy with
  `--archive=tgz`.

## Verify

1. Open the app's Slack **Messages** tab → suggested prompts should appear
   without creating a Request.
2. **DM the bot** "we need a new landing page" → it should stream the first
   intake question, attach 👍 / 👎 feedback buttons after streaming completes,
   and continue turn-by-turn without re-mentioning.
3. **@mention in a non-review channel** → replies in-thread in the `client`
   persona; answer in that same thread without re-mentioning to advance.
4. **@mention in `PROPAGANDA_REVIEW_CHANNEL_ID`** → replies in the `internal`
   persona (operational Brief/Quote language).
5. Check the `requests` table for a row anchored on the thread, and Vercel logs
   for the channel handler.

## Local testing (unchanged)

The deploy path does not replace local testing:

- `npm run dev:server` + `ngrok http 3000` → exercises the Hono `src/slack`
   edge against `/slack/events` (see `slack-setup.md`).
- `npx tsx scripts/simulate-intake.ts "we need a new website"` → drives
  `runIntake` directly with `AGENCY_INTAKE_MODE` to check persona output.
