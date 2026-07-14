/**
 * Self-owned Slack app channel (ADR-0007).
 *
 * Replaces the retired Vercel Connect transport with an app whose OAuth flow,
 * event subscriptions, and bot tokens Agency controls.
 *
 * Slice 01 hosts the OAuth install path:
 * - `GET /slack/install` renders a branded landing page with an "Add to Slack"
 *   CTA. The CTA links to Slack's authorize screen with the configured scopes
 *   and a signed `state` value.
 * - `GET /slack/oauth/callback` exchanges the returned `code` for a long-lived
 *   bot token, upserts the install record, and renders a branded success or
 *   error page.
 *
 * Slice 02 hosts the inbound webhook:
 * - `POST /slack/events` verifies the Slack v0 signature with our own
 *   `SLACK_SIGNING_SECRET`, answers the URL-verification challenge, durably
 *   claims the `event_id` (at-most-once across retries and concurrent cold
 *   starts), parses the event single-stream, and — for a DM — drives intake
 *   under `waitUntil` while acking Slack with `200` immediately. Later slices
 *   extend this handler to mentions, thread replies, and groups/mpim.
 *
 * Slice 03 adds public-channel mentions: a `message.channels` event whose text
 * contains `<@BOT_USER_ID>` starts a Request anchored on the thread root and
 * Agency replies in that thread. There is no `app_mention` subscription, so the
 * single `message.*` stream yields exactly one mention event (no double-fire).
 * Persona routing is unchanged — intake derives the internal vs client persona
 * from the channel id, so a mention in the review channel still routes internal.
 *
 * Slice 04 adds untagged thread continuity: once a mention has opened a Request
 * on a thread, any participant's later untagged `message.channels` reply in that
 * thread continues the same Request without re-tagging the bot. The parser
 * classifies such a reply as `slack.thread.reply`; `runChannelIntake` resolves
 * the Request by `(workspace, channel, thread_ts)` and drives intake — including
 * messages from teammates who did not start the Request. A reply in a thread
 * with no matching Request is dropped, preserving the "ignore unrelated channel
 * chatter" behaviour. Once the Request reaches the terminal `SentToClient`
 * state, `runChannelIntake` routes further thread messages to the client
 * follow-up path instead of re-running intake. Bot-authored and subtype messages
 * are already filtered at the parser, so the thread never loops on Agency's own
 * posts.
 *
 * Slice 05 extends the same mention + thread-continuity behaviour to private
 * channels (`message.groups`) and group DMs (`message.mpim`). Both are single-
 * stream `message.*` events that are not `im`, so the parser derives
 * `slack.mention` / `slack.thread.reply` for them exactly as it does for public
 * channels, and this composition root routes them through the same mention and
 * thread-reply handlers with no channel-type branching. The only setup change is
 * subscribing the app to `message.groups` / `message.mpim` and granting
 * `groups:history` / `mpim:history` (see docs/slack-setup.md and SLACK_BOT_SCOPES).
 */

import { defineChannel, GET, POST } from "eve/channels"
import { createEveClient } from "../../src/agents/eve/client.js"
import { env } from "../../src/env.js"
import { handlePipelineCommand } from "../../src/handlers/pipeline-command.js"
import { handleQuoteCommand } from "../../src/handlers/quote-command.js"
// PDF delivery is retired: the `/quote` button now links to the public Quote
// page (agent/channels/web.ts) instead of (re)generating and uploading a PDF.
// import { deliverQuotePdf } from "../../src/handlers/quote-pdf-action.js"
import { handleRequestsCommand } from "../../src/handlers/requests-command.js"
import { type FeedbackAction, planInteractivity } from "../../src/handlers/review-action.js"
import { fetchThreadHistoryWithToken } from "../../src/intake/context.js"
import {
  clientReplyTraceMetadata,
  recordUserFeedbackScore,
  withLangfuseTrace,
} from "../../src/observability/langfuse.js"
import { handleReviewAction, type ReviewAction } from "../../src/review/actions.js"
import { withRequestBackground } from "../../src/shared/background.js"
import { StaleReviewActionError, ValidationError } from "../../src/shared/errors.js"
import type { RequestStatus, SlackDomainEvent } from "../../src/shared/types.js"
import { type ChannelIntakeInput, runChannelIntake } from "../../src/slack/eve-channel.js"
import { claimEvent } from "../../src/slack/event-dedup.js"
import { renderCallbackPage, renderInstallPage } from "../../src/slack/install-pages.js"
import {
  getDefaultInstallationStore,
  type SlackInstallation,
} from "../../src/slack/installation-store.js"
import {
  ACK_REACTION,
  addReaction,
  buildClientFacingReplyBlocks,
  postMessage,
  setAssistantStatus,
  setAssistantSuggestedPrompts,
  streamDirectMessageReply,
} from "../../src/slack/messenger.js"
import { buildInstallUrl, type CompletedInstall, completeInstall } from "../../src/slack/oauth.js"
import { issueState, verifyState } from "../../src/slack/oauth-state.js"
import {
  openReviewModal,
  postReviewThreadNotice,
  resolveReviewMessage,
} from "../../src/slack/propaganda-messenger.js"
import { interpretSlackEvent } from "../../src/slack/router.js"
import { parseSlashCommand } from "../../src/slack/slash-command.js"
import type { AppHomeOpenedEvent, SlackEvent, SlackEventPayload } from "../../src/slack/types.js"
import { verifySlackSignature } from "../../src/slack/verify-signature.js"
import { sendChannelWelcomeIfOnboardingPending } from "../../src/slack/welcome.js"

/**
 * Collaborators for {@link processSlackEvent}, injected so the single-stream
 * routing decision (DM vs mention vs untagged thread reply) can be unit-tested
 * with in-memory fakes — no database, Slack API, or signature plumbing. Mirrors
 * the `createXWithStore(input, store)` dependency-injection seam used across the
 * lifecycle and Slack modules. Defaults wire the real durable dedup,
 * installation store, and intake transport.
 */
export interface ProcessSlackEventDependencies {
  /** Durably claim an `event_id` for at-most-once processing. */
  readonly claimEvent: (eventId: string) => Promise<boolean>
  /** Resolve the stored install (bot token + bot user id) for a Slack team. */
  readonly getInstall: (teamId: string) => Promise<SlackInstallation | null>
  /** Drive one intake turn for a parsed Slack message. */
  readonly runChannelIntake: (input: ChannelIntakeInput) => Promise<void>
  readonly setSuggestedPrompts: typeof setAssistantSuggestedPrompts
  /**
   * Handle Agency being added to a channel: post the welcome message when the
   * org has not yet completed onboarding.
   */
  readonly onBotJoinedChannel: (input: {
    readonly teamId: string
    readonly channelId: string
    readonly inviterUserId?: string
    readonly install: SlackInstallation
  }) => Promise<void>
}

const defaultProcessDependencies: ProcessSlackEventDependencies = {
  claimEvent,
  getInstall: (teamId) => getDefaultInstallationStore().getInstall(teamId),
  runChannelIntake,
  setSuggestedPrompts: setAssistantSuggestedPrompts,
  onBotJoinedChannel: sendChannelWelcomeIfOnboardingPending,
}

const DIRECT_MESSAGE_SUGGESTED_PROMPTS = [
  {
    title: "Start a new request",
    message: "I need help turning a new project request into a brief and quote.",
  },
  {
    title: "Check request status",
    message: "Can you summarize the status of my active requests?",
  },
] as const

/** A fast `200 OK` ack; Slack only needs to know we received the delivery. */
function ack(): Response {
  return new Response(null, { status: 200 })
}

/** A `200 OK` JSON body, used to reply to a slash command inline. */
function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })
}

/**
 * Build the best-effort emoji acknowledgement for a message Agency will
 * process, posted on the triggering message with the workspace's bot token.
 * `runChannelIntake` fires it before the intake reply, and only for messages we
 * are not ignoring (see {@link ChannelIntakeInput.react}).
 */
function reactionAck(event: SlackDomainEvent, install: SlackInstallation): () => Promise<void> {
  return () =>
    addReaction({
      channelId: event.channelId,
      timestamp: event.messageId,
      name: ACK_REACTION,
      token: install.botToken,
    })
}

/** Parse the verified raw body as a Slack event payload, or `null` if it is not JSON. */
function parseEventBody(rawBody: string): SlackEventPayload | null {
  try {
    return JSON.parse(rawBody) as SlackEventPayload
  } catch {
    return null
  }
}

/**
 * The banner that replaces a review message once its Request has left
 * `InternalReview`, keyed by the action that moved it. Returning the buttons to
 * a plain status line is what actually retires them — Slack keeps action blocks
 * clickable forever otherwise. `requestEdits` also retires the original message
 * because a fresh review message with the regenerated Quote and new buttons is
 * posted below it.
 */
function resolvedReviewBanner(action: ReviewAction): string | undefined {
  switch (action.kind) {
    case "approve":
      return `:white_check_mark: *Approved* by <@${action.actor}> — sent to the client.`
    case "requestEdits":
      return `:pencil2: *Edits requested* by <@${action.actor}> — the quote has been regenerated. A new review message is posted below.`
    case "sendBack":
      return `:leftwards_arrow_with_hook: *Sent back for client info* by <@${action.actor}> — the client thread has reopened.`
    default:
      return undefined
  }
}

/**
 * Plain-English description of where a request already is, for the notice we
 * show an admin who clicked a button that no longer applies. Avoids leaking the
 * internal status names (e.g. `SentToClient`) into a message a person reads.
 */
function describeRequestStatus(status: RequestStatus): string {
  switch (status) {
    case "SentToClient":
      return "approved and sent to the client"
    case "ApprovedNextStep":
      return "approved"
    case "NeedsClientInfo":
      return "sent back to the client for more information"
    case "DraftingQuote":
      return "sent back to be re-drafted"
    case "Closed":
      return "closed"
    default:
      return "already handled"
  }
}

/**
 * Run a review action in the background and make its outcome visible to the
 * admin, who has already seen their modal close by the time this runs:
 *
 *   - success on a terminal action → overwrite the message with a status banner,
 *     which also removes the now-stale buttons;
 *   - {@link StaleReviewActionError} → an expected no-op (the Request already
 *     moved on); post an informational thread reply and log at info;
 *   - any other error → a real failure; post an apologetic thread reply and log.
 *
 * Posting the feedback is best-effort: if it fails we only log, since the action
 * itself has already settled.
 */
async function runReviewAction(action: ReviewAction): Promise<void> {
  try {
    await handleReviewAction(action)
    const banner = resolvedReviewBanner(action)
    if (banner) {
      await resolveReviewMessage(action.reviewThread, banner)
    }
  } catch (error) {
    if (error instanceof StaleReviewActionError) {
      console.info("Slack interactivity: stale review action ignored", {
        action: action.kind,
        status: error.currentStatus,
        requestId: error.requestId,
      })
    } else {
      console.error("Slack interactivity: review action failed", error)
    }

    const notice =
      error instanceof StaleReviewActionError
        ? `:information_source: Hey <@${action.actor}>, this request has already been ${describeRequestStatus(error.currentStatus)}, so your click didn't change anything. The buttons on the message above are no longer active.`
        : `:warning: Sorry <@${action.actor}>, something went wrong and that didn't go through. Please try again in a moment — if it keeps happening, let the team know.`

    try {
      await postReviewThreadNotice(action.reviewThread, notice)
    } catch (postError) {
      console.error("Slack interactivity: failed to post review-action notice", postError)
    }
  }
}

export async function runFeedbackAction(feedback: FeedbackAction): Promise<void> {
  try {
    console.info("Slack interactivity: feedback received", {
      channelId: feedback.channelId,
      messageTs: feedback.messageTs,
      userId: feedback.userId,
      value: feedback.value,
      traceId: feedback.traceId,
    })

    // Score the Langfuse trace that produced the reply. Replies posted before
    // tracing shipped (or from untraced flows) carry no trace id; their clicks
    // stay log-only rather than failing.
    if (feedback.traceId) {
      await recordUserFeedbackScore({
        traceId: feedback.traceId,
        value: feedback.value,
        slackUserId: feedback.userId,
        channelId: feedback.channelId,
        messageTs: feedback.messageTs,
      })
    }
  } catch (error) {
    if (error instanceof Error) {
      console.warn("Slack interactivity: feedback recording failed", { error: error.message })
      return
    }
    console.warn("Slack interactivity: feedback recording failed", { error: String(error) })
  }
}

/**
 * Slack delivers interactivity as `application/x-www-form-urlencoded` with the
 * JSON payload in a single `payload` field. Extract and parse it, returning
 * `null` when the field is absent or not valid JSON.
 */
function parseInteractivityBody(rawBody: string): unknown | null {
  const payloadJson = new URLSearchParams(rawBody).get("payload")
  if (!payloadJson) {
    return null
  }
  try {
    return JSON.parse(payloadJson)
  } catch {
    return null
  }
}

/**
 * Drive one inbound Slack event after it has been verified and acked.
 *
 * Claims the `event_id` for at-most-once processing, resolves the Client
 * Workspace's stored bot token, parses the event single-stream, and advances
 * intake for direct messages, public-channel mentions, and untagged thread
 * replies that continue an existing Request. Private channels (`groups`) and
 * group DMs (`mpim`) ride the same mention / thread-reply handlers (slice 05).
 */
export async function processSlackEvent(
  payload: SlackEventPayload,
  deps: ProcessSlackEventDependencies = defaultProcessDependencies,
): Promise<void> {
  const eventId = payload.event_id
  if (eventId) {
    const claimed = await deps.claimEvent(eventId)
    if (!claimed) {
      console.info("Slack events: dropping duplicate delivery", { eventId })
      return
    }
  }

  const teamId =
    payload.team_id ?? (typeof payload.event?.team === "string" ? payload.event.team : undefined)
  if (!teamId) {
    console.warn("Slack events: payload missing team id", { eventId })
    return
  }

  const install = await deps.getInstall(teamId)
  if (!install) {
    console.warn("Slack events: no install on record for team", { teamId, eventId })
    return
  }

  if (isAppHomeOpenedEvent(payload.event)) {
    await handleAppHomeOpened(payload.event, install, deps.setSuggestedPrompts)
    return
  }

  // A `member_joined_channel` event for the bot's own user id means Agency was
  // just added to a channel. It carries no message shape, so handle it here —
  // before the message parser, which would reject it as unparseable — and
  // welcome the channel when the org has not finished onboarding.
  if (payload.event?.type === "member_joined_channel") {
    const joinedUser = typeof payload.event.user === "string" ? payload.event.user : undefined
    const channelId = typeof payload.event.channel === "string" ? payload.event.channel : undefined
    const inviter = payload.event["inviter"]
    const inviterUserId = typeof inviter === "string" ? inviter : undefined
    if (joinedUser === install.botUserId) {
      if (channelId) {
        await deps.onBotJoinedChannel({
          teamId,
          channelId,
          ...(inviterUserId ? { inviterUserId } : {}),
          install,
        })
      } else {
        // The bot joined but the delivery has no channel — the welcome is lost
        // and the event id is already claimed, so surface the malformed payload.
        console.warn("Slack events: bot join missing channel id", { teamId, eventId })
      }
    }
    return
  }

  const interpretation = interpretSlackEvent(payload, { botUserId: install.botUserId })

  // A deliberate skip (bot-echo, edit/join subtype, empty assistant root) is a
  // routine, expected delivery — not an error. Log it quietly so it never masks
  // a genuinely malformed payload, which we still surface as a warning below.
  if (interpretation.outcome === "ignored") {
    console.info("Slack events: ignoring routine event", {
      eventId,
      reason: interpretation.reason,
      eventType: payload.event?.type,
      subtype: payload.event?.subtype,
      channelType: payload.event?.channel_type,
    })
    return
  }

  if (interpretation.outcome === "unparseable") {
    console.warn("Slack events: unparseable or unsupported event", {
      eventId,
      reason: interpretation.reason,
      eventType: payload.event?.type,
      subtype: payload.event?.subtype,
      channelType: payload.event?.channel_type,
      hasThreadTs: Boolean(payload.event?.thread_ts),
      hasText: Boolean(payload.event?.text),
      hasUser: Boolean(payload.event?.user),
      botId: payload.event?.bot_id,
    })
    return
  }

  const event = interpretation.event

  // Slice 02 proves the pipeline on direct messages; slice 03 adds public-channel
  // mentions; slice 04 continues a Request from untagged thread replies; slice 05
  // routes private channels (`groups`) and group DMs (`mpim`) through the same
  // mention / thread-reply handlers (they are `message.*` events that are not
  // `im`, so the parser classifies them identically to public channels).
  //
  // Each turn runs inside a Langfuse trace: userId/sessionId group traces per
  // person and per conversation thread, metadata carries the Slack coordinates
  // for filtering, and the client-facing reply is linked back to the trace via
  // Slack message metadata so the 👍/👎 feedback buttons score the right trace.
  const turnTrace = (name: string, surface: "dm" | "channel") => ({
    name,
    userId: event.userId,
    sessionId: `${event.channelId}:${event.threadId}`,
    input: event.text,
    metadata: {
      slackTeamId: event.workspaceId,
      slackChannelId: event.channelId,
      slackThreadTs: event.threadId,
      slackMessageTs: event.messageId,
    },
    tags: ["slack", surface],
  })

  if (event.kind === "slack.direct_message") {
    await withLangfuseTrace(turnTrace("slack-dm-turn", "dm"), () =>
      runDirectMessageIntake(event, install, deps.runChannelIntake),
    )
    return
  }

  if (event.kind === "slack.mention") {
    await withLangfuseTrace(turnTrace("slack-mention-turn", "channel"), () =>
      runChannelMentionIntake(event, install, deps.runChannelIntake),
    )
    return
  }

  if (event.kind === "slack.thread.reply") {
    await withLangfuseTrace(turnTrace("slack-thread-reply-turn", "channel"), () =>
      runChannelThreadReplyIntake(event, install, deps.runChannelIntake),
    )
    return
  }
}

function isAppHomeOpenedEvent(event: SlackEvent | undefined): event is AppHomeOpenedEvent {
  return event?.type === "app_home_opened"
}

async function handleAppHomeOpened(
  event: AppHomeOpenedEvent,
  install: SlackInstallation,
  setSuggestedPrompts: ProcessSlackEventDependencies["setSuggestedPrompts"],
): Promise<void> {
  if (event.tab !== "messages" || !event.channel) {
    return
  }

  try {
    await setSuggestedPrompts({
      channelId: event.channel,
      prompts: DIRECT_MESSAGE_SUGGESTED_PROMPTS,
      token: install.botToken,
    })
  } catch (error) {
    console.warn("Slack events: could not set assistant suggested prompts", error)
  }
}

/**
 * Show the agent's native "is thinking…" loading status on the event's thread,
 * best-effort. `runChannelIntake` invokes this only once it has committed to
 * replying, so ignored chatter never triggers it. Slack clears the status
 * automatically when the reply posts (or after a ~2 minute timeout), so there
 * is no placeholder message to clean up. Failures — e.g. a Slack surface where
 * the assistant indicator does not apply — are swallowed so the cosmetic status
 * never blocks intake.
 */
async function showThinkingStatus(event: SlackDomainEvent, token: string): Promise<void> {
  try {
    await setAssistantStatus({
      channelId: event.channelId,
      threadTs: event.threadId,
      status: "Thinking…",
      token,
    })
  } catch (error) {
    console.warn("Slack events: could not set assistant thinking status", error)
  }
}

/**
 * Run intake for a verified DM and reply in the same DM using the workspace's
 * stored bot token. A plain top-level DM is anchored on the DM channel id (the
 * DM thread key), so multi-turn DMs continue without the user re-mentioning the
 * bot. A Slack Assistant–pane message is threaded — its `threadId` is the
 * assistant thread root rather than the channel id — so it is anchored on that
 * root and the reply (and the "Thinking…" status) thread back into the pane.
 */
async function runDirectMessageIntake(
  event: SlackDomainEvent,
  install: SlackInstallation,
  runIntake: ProcessSlackEventDependencies["runChannelIntake"],
): Promise<void> {
  // For a plain DM `threadId === channelId` (reply unthreaded, as before); for an
  // assistant-pane message `threadId` is the thread root, so reply in that thread.
  const isAssistantThread = event.threadId !== event.channelId
  await runIntake({
    kind: event.kind,
    surface: "im",
    slackTeamId: event.workspaceId,
    slackChannelId: event.channelId,
    threadTs: event.threadId,
    messageTs: event.messageId,
    userId: event.userId,
    text: event.text,
    timestamp: event.timestamp,
    threadMessages: [
      { userId: event.userId, text: event.text, timestamp: event.timestamp, isBot: false },
    ],
    fetchThreadHistory: () =>
      fetchThreadHistoryWithToken({
        channelId: event.channelId,
        threadTs: event.threadId,
        token: install.botToken,
      }),
    beginThinking: () => showThinkingStatus(event, install.botToken),
    reply: async (text) => {
      await streamDirectMessageReply({
        channelId: event.channelId,
        chunks: singleTextChunk(text),
        ...(isAssistantThread ? { threadTs: event.threadId } : {}),
        token: install.botToken,
      })
    },
    react: reactionAck(event, install),
  })
}

async function* singleTextChunk(text: string): AsyncIterable<string> {
  yield text
}

/**
 * Run intake for a verified public-channel mention and reply in the mention's
 * thread using the workspace's stored bot token.
 *
 * The Request is anchored on the thread root (`event.threadId`, which the parser
 * derives from `thread_ts` when present else the message `ts`), so later
 * untagged replies in the same thread resolve back to this Request (continuity
 * lands in slice 04). The reply posts with `threadTs` so Agency answers in a
 * thread under the mention rather than at the channel root.
 */
async function runChannelMentionIntake(
  event: SlackDomainEvent,
  install: SlackInstallation,
  runIntake: ProcessSlackEventDependencies["runChannelIntake"],
): Promise<void> {
  await runIntake({
    kind: event.kind,
    surface: "channel",
    slackTeamId: event.workspaceId,
    slackChannelId: event.channelId,
    threadTs: event.threadId,
    messageTs: event.messageId,
    userId: event.userId,
    text: event.text,
    timestamp: event.timestamp,
    threadMessages: [
      { userId: event.userId, text: event.text, timestamp: event.timestamp, isBot: false },
    ],
    fetchThreadHistory: () =>
      fetchThreadHistoryWithToken({
        channelId: event.channelId,
        threadTs: event.threadId,
        token: install.botToken,
      }),
    beginThinking: () => showThinkingStatus(event, install.botToken),
    reply: async (text) => {
      await postMessage({
        channelId: event.channelId,
        text,
        blocks: buildClientFacingReplyBlocks(text),
        threadTs: event.threadId,
        token: install.botToken,
        metadata: clientReplyTraceMetadata(text),
      })
    },
    react: reactionAck(event, install),
  })
}

/**
 * Continue an existing Request from an untagged public-channel thread reply.
 *
 * The parser anchors the event on the thread root (`event.threadId`), so
 * `runChannelIntake` resolves it back to the Request opened by the original
 * mention and drives the next intake turn — even when the reply comes from a
 * teammate who did not start the Request. A reply in a thread with no matching
 * Request is dropped by `runChannelIntake` (the "ignore unrelated channel
 * chatter" rule); once the Request is `SentToClient`, the same call routes the
 * reply to the client follow-up path instead of re-running intake. The reply
 * posts threaded on the root so Agency answers under the original mention.
 */
async function runChannelThreadReplyIntake(
  event: SlackDomainEvent,
  install: SlackInstallation,
  runIntake: ProcessSlackEventDependencies["runChannelIntake"],
): Promise<void> {
  await runIntake({
    kind: event.kind,
    surface: "channel",
    slackTeamId: event.workspaceId,
    slackChannelId: event.channelId,
    threadTs: event.threadId,
    messageTs: event.messageId,
    userId: event.userId,
    text: event.text,
    timestamp: event.timestamp,
    threadMessages: [
      { userId: event.userId, text: event.text, timestamp: event.timestamp, isBot: false },
    ],
    fetchThreadHistory: () =>
      fetchThreadHistoryWithToken({
        channelId: event.channelId,
        threadTs: event.threadId,
        token: install.botToken,
      }),
    beginThinking: () => showThinkingStatus(event, install.botToken),
    reply: async (text) => {
      await postMessage({
        channelId: event.channelId,
        text,
        blocks: buildClientFacingReplyBlocks(text),
        threadTs: event.threadId,
        token: install.botToken,
        metadata: clientReplyTraceMetadata(text),
      })
    },
    react: reactionAck(event, install),
  })
}

/**
 * Run the install-time Onboarding Scan for a freshly installed workspace.
 *
 * Seeds initial Client Memory from workspace metadata plus external company
 * research (it does not read Slack history) so a Client Workspace has context
 * before its first Request. Best-effort: the scan needs the authorizing user
 * for attribution, and any failure is logged rather than surfaced to the
 * installer. `invokeMemoryOnboard` is idempotent on the workspace id, so a
 * concurrent first message that provisions the Client first simply no-ops.
 */
async function runInstallOnboardingScan(install: CompletedInstall): Promise<void> {
  if (!install.installedByUserId) {
    console.warn("Slack install: no authorizing user on OAuth response; skipping Onboarding Scan", {
      teamId: install.teamId,
    })
    return
  }
  try {
    await createEveClient().invokeMemoryOnboard({
      slackWorkspaceId: install.teamId,
      installedByUserId: install.installedByUserId,
      ...(install.teamName ? { slackTeamName: install.teamName } : {}),
    })
  } catch (error) {
    console.error("Slack install: Onboarding Scan failed", error)
  }
}

export default defineChannel({
  routes: [
    GET("/slack/install", async () => {
      const signingSecret = env.SLACK_SIGNING_SECRET
      if (!signingSecret) {
        console.error("Slack install: SLACK_SIGNING_SECRET is not configured")
        return new Response(renderCallbackPage(false), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      }
      // `state` is a signed, self-verifying CSRF token echoed back on the
      // callback — no server-side session store needed (see oauth-state.ts).
      const state = issueState(signingSecret, crypto.randomUUID(), Date.now())
      return new Response(renderInstallPage(buildInstallUrl(state)), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    }),

    GET("/slack/oauth/callback", async (req, args) => {
      const url = new URL(req.url)
      const error = url.searchParams.get("error")
      if (error) {
        return new Response(renderCallbackPage(false), {
          status: 400,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      }

      // Reject the callback unless it carries a `state` we signed and that has
      // not expired — this is what stops a forged authorization from binding an
      // attacker-chosen workspace (CSRF).
      const signingSecret = env.SLACK_SIGNING_SECRET
      const state = url.searchParams.get("state")
      if (!signingSecret || !state || !verifyState(state, signingSecret, Date.now())) {
        console.warn("Slack OAuth callback: missing or invalid state; rejecting")
        return new Response(renderCallbackPage(false), {
          status: 400,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      }

      const code = url.searchParams.get("code")
      if (!code) {
        return new Response(renderCallbackPage(false), {
          status: 400,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      }

      try {
        const install = await completeInstall(code)
        // A failed exchange throws before this line, so the row is never partial.
        await getDefaultInstallationStore().saveInstall(install)
        // Seed initial Client Memory in the background so the install response
        // stays fast; the scan is best-effort and idempotent.
        args.waitUntil(runInstallOnboardingScan(install))
        return new Response(renderCallbackPage(true), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      } catch (installError) {
        console.error("Slack OAuth install failed", installError)
        return new Response(renderCallbackPage(false), {
          status: 400,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      }
    }),

    POST("/slack/events", async (req, args) => {
      // Read the body once so we can both verify the HMAC and re-parse it; the
      // verifier needs the exact bytes Slack signed.
      const rawBody = await req.text()

      const signingSecret = env.SLACK_SIGNING_SECRET
      if (!signingSecret) {
        console.error("Slack events: SLACK_SIGNING_SECRET is not configured")
        return new Response("Server not configured", { status: 500 })
      }

      if (!verifySlackSignature(rawBody, req.headers, signingSecret)) {
        console.warn("Slack events: signature verification failed; rejecting request")
        return new Response("Invalid request signature", { status: 401 })
      }

      const payload = parseEventBody(rawBody)
      if (!payload) {
        console.warn("Slack events: verified request body was not valid JSON")
        return new Response("Invalid request body", { status: 400 })
      }

      // Answer Slack's one-time URL-verification challenge during app setup.
      if (payload.type === "url_verification" && typeof payload.challenge === "string") {
        return new Response(payload.challenge, {
          status: 200,
          headers: { "content-type": "text/plain" },
        })
      }

      // Ack fast; intake runs in the background. Every delivery — including
      // Slack `http_timeout` retries — reaches the durable event-id claim in
      // processSlackEvent, which is what suppresses true duplicates. Dropping a
      // timeout retry here would silently lose events whose first attempt died
      // before claiming (cold start, stalled verify/parse, or instance death).
      args.waitUntil(
        withRequestBackground(args.waitUntil, () =>
          processSlackEvent(payload).catch((error) => {
            console.error("Slack events: background processing failed", error)
          }),
        ),
      )
      return ack()
    }),

    POST("/slack/interactivity", async (req, args) => {
      // Verify against the exact signed bytes, same as /slack/events.
      const rawBody = await req.text()

      const signingSecret = env.SLACK_SIGNING_SECRET
      if (!signingSecret) {
        console.error("Slack interactivity: SLACK_SIGNING_SECRET is not configured")
        return new Response("Server not configured", { status: 500 })
      }

      if (!verifySlackSignature(rawBody, req.headers, signingSecret)) {
        console.warn("Slack interactivity: signature verification failed; rejecting request")
        return new Response("Invalid request signature", { status: 401 })
      }

      const raw = parseInteractivityBody(rawBody)
      if (raw === null) {
        console.warn("Slack interactivity: verified request body had no JSON payload")
        return new Response("Invalid request body", { status: 400 })
      }

      try {
        const plan = await planInteractivity(raw)

        switch (plan.kind) {
          case "open_modal":
            // The trigger_id expires in ~3s, so open the modal inline (not under
            // waitUntil) before acking.
            await openReviewModal(plan.triggerId, plan.view)
            return ack()

          case "run_action": {
            // Approve/Request-Edits regenerate or deliver via the LLM, which is
            // far slower than Slack's 3s window — run it in the background and
            // ack now. An empty 200 also closes the submitting modal. Because the
            // work runs after the ack, a failure (or a stale no-op) would
            // otherwise be invisible to the admin, so post the outcome back into
            // the review thread.
            const { action } = plan
            args.waitUntil(withRequestBackground(args.waitUntil, () => runReviewAction(action)))
            return ack()
          }

          case "record_feedback": {
            args.waitUntil(
              withRequestBackground(args.waitUntil, () => runFeedbackAction(plan.feedback)),
            )
            return ack()
          }

          // PDF delivery is retired: the `/quote` "View quote" button is now a
          // URL link button that the browser opens directly, so its interaction
          // is acked as an "ignore" (below) with no server-side work.
          // case "send_quote_pdf": {
          //   const { quoteId, channelId, teamId } = plan
          //   args.waitUntil(
          //     withRequestBackground(args.waitUntil, () =>
          //       deliverQuotePdf({ quoteId, channelId, teamId }).catch((error) => {
          //         console.error("Slack interactivity: quote PDF delivery failed", error)
          //       }),
          //     ),
          //   )
          //   return ack()
          // }

          case "ignore":
            console.info("Slack interactivity: ignoring payload", { reason: plan.reason })
            return ack()
        }
      } catch (error) {
        // A malformed/unmapped action is a client problem, not ours; ack so Slack
        // does not surface a generic failure banner, and log for diagnosis.
        if (error instanceof ValidationError) {
          console.warn("Slack interactivity: rejected payload", { error: error.message })
          return ack()
        }
        console.error("Slack interactivity: unexpected failure", error)
        return ack()
      }
    }),

    POST("/slack/commands", async (req) => {
      // Verify against the exact signed bytes, same as /slack/events. Slack posts
      // slash commands as flat urlencoded fields (no `payload` wrapper).
      const rawBody = await req.text()

      const signingSecret = env.SLACK_SIGNING_SECRET
      if (!signingSecret) {
        console.error("Slack commands: SLACK_SIGNING_SECRET is not configured")
        return new Response("Server not configured", { status: 500 })
      }

      if (!verifySlackSignature(rawBody, req.headers, signingSecret)) {
        console.warn("Slack commands: signature verification failed; rejecting request")
        return new Response("Invalid request signature", { status: 401 })
      }

      const command = parseSlashCommand(rawBody)
      if (!command) {
        console.warn("Slack commands: verified body was not a slash command")
        return new Response("Invalid request body", { status: 400 })
      }

      // Each command's lookup is a handful of indexed queries, well inside
      // Slack's 3s window, so reply inline (ephemeral) rather than via
      // response_url. `/requests` is client-facing; `/pipeline` is the
      // admin/vendor view and gates on channel + admin inside its handler.
      try {
        switch (command.command) {
          case "/requests":
            return jsonResponse(await handleRequestsCommand(command))
          case "/pipeline":
            return jsonResponse(await handlePipelineCommand(command))
          case "/quote":
            return jsonResponse(await handleQuoteCommand(command))
          default:
            console.info("Slack commands: ignoring unknown command", { command: command.command })
            return jsonResponse({ response_type: "ephemeral", text: "Unknown command." })
        }
      } catch (error) {
        console.error("Slack commands: failed to handle command", error)
        return jsonResponse({
          response_type: "ephemeral",
          text: "Something went wrong handling that command. Please try again.",
        })
      }
    }),
  ],
})
