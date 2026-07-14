# Slack App Setup

This guide configures the client-facing Slack app that lives in each **Client Workspace**.

## 1. Create a Slack app

1. Go to [https://api.slack.com/apps](https://api.slack.com/apps) and click **Create New App**.
2. Choose **From scratch**.
3. Name it `Agency` and pick a development workspace.

## 2. Add OAuth scopes and Agent messaging

The self-owned app uses **single-stream ingest** (ADR-0007): it reads the
`message.*` history streams and detects mentions by matching the bot user id in
message text, so there is no `app_mentions:read` scope and no `app_mention`
event. These scopes mirror `SLACK_BOT_SCOPES` in `src/slack/oauth.ts`.

1. Open **OAuth & Permissions**.
2. Under **Bot Token Scopes**, add:
   - `assistant:write` — set suggested prompts in the app's Agent messaging experience.
   - `channels:history` — read public-channel messages and thread context.
   - `im:history` — read direct messages.
   - `groups:history` — read private-channel messages.
   - `mpim:history` — read group-DM messages.
   - `chat:write` — post replies in threads.
   - `im:write` — open/post direct messages.
   - `reactions:write` — add the fast 👀 acknowledgement on messages Agency processes.
   - `users:read` — resolve the requester's display name for the admin review (otherwise it shows a raw Slack user id).
   - `team:read` — resolve the company/workspace name for the admin review (otherwise it shows a `Workspace T…` placeholder).
   - `commands` — receive the `/requests` slash command.
3. Do **not** add `chat:write.public` unless the bot must post in public channels it has not been invited to.
4. After changing scopes, **reinstall the app** to every workspace — existing bot tokens keep their old scopes until the app is reinstalled, so `users.info` / `team.info` will keep failing (and names will keep showing as ids) until you do.
5. In the app manifest, include `features.agent_view` with an `agent_description`. This enables Slack's Agent messaging experience; Agency uses it for the app Messages tab and suggested prompts, while actual intake still comes from `message.*` events.

## 3. Enable Events API

1. Open **Event Subscriptions** and turn it on.
2. Set the **Request URL** to `https://your-domain/slack/events`.
3. Subscribe to the bot events **app_home_opened**, **message.channels**,
   **message.im**, **message.groups**, and **message.mpim**. (No `app_mention` —
   mentions are detected from the `message.*` stream by matching the bot user id.)
   `app_home_opened` is only used when the Agent messaging Messages tab opens;
   it seeds suggested prompts and does not create a Request.
4. Also subscribe to **member_joined_channel** — Agency uses it to post a
   welcome message when it is added to a channel in an org that has not yet
   completed onboarding. (No extra scope is required beyond the history scopes
   already granted.)
5. Save changes.

## 3a. Enable Interactivity

Required for the internal review buttons (Approve / Request Edits / Send Back)
and their modals — without this, Slack shows "This app is not configured to
handle interactive responses".

1. Open **Interactivity & Shortcuts** and turn it on.
2. Set the **Request URL** to `https://your-domain/slack/interactivity`.
3. Save changes.

## 3b. Add the `/requests` slash command

Lets a client list their workspace's open Requests and each one's status, replied
ephemerally (only the invoking member sees it). Posts to `/slack/commands`, which
verifies the v0 signature and dispatches to `src/handlers/requests-command.ts`.

1. Open **Slash Commands** and **Create New Command**.
2. **Command:** `/requests`.
3. **Request URL:** `https://your-domain/slack/commands`.
4. **Short description:** `Show your active requests and their status`.
5. Save, then **reinstall the app** so the new `commands` scope takes effect.

Add a second command for the admin/vendor pipeline view, which lists every
Client's active Requests and their status. It is gated in
`src/handlers/pipeline-command.ts` so it only works when invoked from the
configured review channel (`PROPAGANDA_REVIEW_CHANNEL_ID` inside
`PROPAGANDA_WORKSPACE_ID`) by a Propaganda admin (`PROPAGANDA_ADMIN_USER_IDS` /
`PROPAGANDA_ADMIN_USER_GROUP_ID`, or the `propaganda_admins` table); anywhere
else it replies with a private "not authorized" notice.

1. **Create New Command** again.
2. **Command:** `/pipeline`.
3. **Request URL:** `https://your-domain/slack/commands` (same route).
4. **Short description:** `Show all active requests in the pipeline and their status`.

Add a third command, `/quote`, which lists the active quotes the invoker can
fetch — each with a **Get the PDF** button that posts the quote PDF into the
channel, regenerating it first if the stored PDF is missing or no longer
resolves. It is dispatched to `src/handlers/quote-command.ts`; a client sees only
their own workspace's quotes, while a Propaganda admin in the review channel sees
every Client's. The button click posts to `/slack/interactivity`, so
**Interactivity must be enabled** (see step 3) for the command to deliver a PDF.

1. **Create New Command** again.
2. **Command:** `/quote`.
3. **Request URL:** `https://your-domain/slack/commands` (same route).
4. **Short description:** `Get the PDF for one of your active quotes`.

## 4. Configure OAuth redirect

1. In **OAuth & Permissions**, set **Redirect URL(s)** to `https://your-domain/slack/oauth/callback`.
2. Copy the **Client ID** and **Client Secret** into `.env` as `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`.
3. Set `SLACK_REDIRECT_URI` to the same redirect URL.

## 5. Copy credentials to `.env`

```
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
SLACK_CLIENT_ID=...
SLACK_CLIENT_SECRET=...
SLACK_REDIRECT_URI=https://your-domain/slack/oauth/callback
```

## 6. Dev tunnel

For local development, expose the local server with a public HTTPS URL.

Using `ngrok`:

```bash
ngrok http 3000
```

Then update the Slack app URLs to use the `https://*.ngrok-free.app` domain.

## 7. Install the app in a Client Workspace

1. Visit `https://your-domain/slack/install`.
2. Authorize the app in the client's workspace.
3. Invite `@Agency` to the channel where requests will be posted.

## 8. Test the Agent messaging and mention flows

Open the app's Slack **Messages** tab first. Agency should show suggested prompts
from `app_home_opened` without creating a Request.

DM `@Agency` with `we need help with a new website`. Agency should stream the
reply in the DM and add 👍 / 👎 feedback buttons after the final streamed answer.

In an invited channel, type `@Agency we need help with a new website`. Agency
should reply in a thread with feedback buttons and create a Request record. Then
reply in the same thread without tagging `@Agency`; Agency should continue the
same Request.

The same mention + thread-continuity behavior works in **private channels** and **group DMs**: mention `@Agency` to start a Request, then reply untagged in the thread to continue it.

Do not set up `eve channels add slack` or the old Vercel Connect `slack/agency`
connector. Slack events now arrive through the self-owned app at `/slack/events`.
