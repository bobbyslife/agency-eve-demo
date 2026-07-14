/**
 * Slack Messenger — outbound Slack replies.
 *
 * This module owns all Slack-specific formatting and delivery. Downstream
 * modules call these helpers with a `SlackDomainEvent` and plain text; the
 * helpers translate them into Slack Web API calls.
 */

import type { KnownBlock, View } from "@slack/types"
import { WebClient } from "@slack/web-api"
import { z } from "zod"
import { env } from "../env"
import { clientReplyTraceMetadata, type SlackMessageMetadata } from "../observability/langfuse"
import type { SlackDomainEvent } from "../shared/types"
import { WorkspaceId } from "../shared/types"
import { getDefaultInstallationStore, type InstallationStore } from "./installation-store"
import { markdownToMrkdwn } from "./mrkdwn"

/**
 * Emoji posted as a fast "got it" acknowledgement on a message Agency is about
 * to process (a mention or a reply continuing a mentioned thread). It lands
 * before the slower intake reply, so the user sees the agent ack the message
 * immediately. `eyes` (👀) is the conventional "I'm on it" signal.
 */
export const ACK_REACTION = "eyes"

export const FEEDBACK_BUTTONS_ACTION_ID = "feedback_buttons"

const FEEDBACK_BLOCK = z
  .custom<KnownBlock>((block): block is KnownBlock => {
    return (
      typeof block === "object" &&
      block !== null &&
      "type" in block &&
      block.type === "context_actions"
    )
  })
  .parse({
    type: "context_actions",
    elements: [
      // `context_actions` only accepts `feedback_buttons` / `icon_button`
      // elements — plain `button` elements are rejected with `invalid_blocks`.
      // The clicked button's `value` arrives as `actions[0].value` in the
      // interaction payload, so these must stay in sync with the handler's
      // feedbackValueSchema ("positive" | "negative").
      {
        type: "feedback_buttons",
        action_id: FEEDBACK_BUTTONS_ACTION_ID,
        positive_button: {
          text: { type: "plain_text", text: "Good response" },
          accessibility_label: "Mark this reply as helpful",
          value: "positive",
        },
        negative_button: {
          text: { type: "plain_text", text: "Bad response" },
          accessibility_label: "Mark this reply as unhelpful",
          value: "negative",
        },
      },
    ],
  })

export function appendFeedbackButtonsToBlocks(blocks: KnownBlock[]): KnownBlock[] {
  return [...blocks, FEEDBACK_BLOCK]
}

export function buildClientFacingReplyBlocks(text: string): KnownBlock[] {
  return appendFeedbackButtonsToBlocks([
    { type: "section", text: { type: "mrkdwn", text: markdownToMrkdwn(text) } },
  ])
}

export interface SlackDmChannel {
  readonly channelId: string
}

/** Result of a successful Slack post. */
export interface SlackPostResult {
  readonly ok: true
  readonly messageId: string
}

/** Result of a successful ephemeral post. */
export interface SlackEphemeralResult {
  readonly ok: true
}

/** Slack API error wrapper. */
export class SlackMessengerError extends Error {
  readonly name = "SlackMessengerError"

  constructor(
    readonly action: string,
    readonly originalError: unknown,
  ) {
    super(`Slack ${action} failed: ${String(originalError)}`)
  }
}

/**
 * Resolve the bot token for a workspace from the self-owned app's install store.
 *
 * The argument is the Slack `team_id` (carried as the branded `WorkspaceId` at
 * the event layer). Each Client Workspace has its own long-lived bot token
 * written by the OAuth install flow (ADR-0007), so Agency can serve many
 * workspaces at once. Returns `null` when the team has no install on record —
 * there is no single-`SLACK_BOT_TOKEN` env fallback.
 *
 * The store is injectable to keep this resolver unit-testable without a
 * database, mirroring `lifecycle/manager.ts`.
 */
export async function getSlackTokenForWorkspace(
  workspaceId: WorkspaceId,
  store: InstallationStore = getDefaultInstallationStore(),
): Promise<string | null> {
  const install = await store.getInstall(workspaceId)
  return install?.botToken ?? null
}

/**
 * Return true when the workspace id belongs to the internal Propaganda
 * workspace configured by PROPAGANDA_WORKSPACE_ID.
 */
export function isPropagandaWorkspace(workspaceId: WorkspaceId): boolean {
  return workspaceId === env.PROPAGANDA_WORKSPACE_ID
}

/**
 * Resolve a Slack user's human-readable display name via `users.info`.
 *
 * `teamId` is the Slack `team_id` of the workspace the user belongs to; its
 * install token is used for the lookup (a user id only resolves with a token
 * for that user's own workspace). Prefers the profile display name, then real
 * name. Best-effort: returns `undefined` when the workspace has no install on
 * record or the API call fails, so callers can fall back to the raw id.
 */
export async function getUserDisplayName(
  teamId: string,
  userId: string,
): Promise<string | undefined> {
  const token = await getSlackTokenForWorkspace(WorkspaceId(teamId))
  if (!token) {
    return undefined
  }

  try {
    const client = new WebClient(token)
    const response = await client.users.info({ user: userId })
    if (!response.ok || !response.user) {
      return undefined
    }
    const user = response.user
    const candidate =
      user.profile?.display_name?.trim() ||
      user.profile?.real_name?.trim() ||
      user.real_name?.trim() ||
      user.name?.trim()
    return candidate || undefined
  } catch {
    return undefined
  }
}

/**
 * Resolve a Slack workspace's human-readable name via `team.info`.
 *
 * `teamId` is the Slack `team_id`; its install token is used for the lookup.
 * Best-effort: returns `undefined` when the workspace has no install on record
 * or the API call fails (e.g. the install predates the `team:read` scope), so
 * callers can fall back to a stored name. Used to give the admin review the
 * company name instead of a `Workspace T…` placeholder.
 */
export async function getTeamName(teamId: string): Promise<string | undefined> {
  const token = await getSlackTokenForWorkspace(WorkspaceId(teamId))
  if (!token) {
    return undefined
  }

  try {
    const client = new WebClient(token)
    const response = await client.team.info({ team: teamId })
    if (!response.ok || !response.team) {
      return undefined
    }
    return response.team.name?.trim() || undefined
  } catch {
    return undefined
  }
}

async function getClient(workspaceId: WorkspaceId, token?: string): Promise<WebClient> {
  if (token) {
    return new WebClient(token)
  }
  const resolved = await getSlackTokenForWorkspace(workspaceId)
  if (!resolved) {
    throw new SlackMessengerError(
      "resolve-token",
      `No Slack install on record for workspace ${workspaceId}`,
    )
  }
  return new WebClient(resolved)
}

export interface PostMessageOptions {
  readonly channelId: string
  readonly text?: string
  readonly blocks?: KnownBlock[]
  readonly threadTs?: string
  readonly token?: string | undefined
  /**
   * Slack message metadata, invisible to users but echoed back in
   * `block_actions` payloads. Used to carry the Langfuse trace id on
   * client-facing replies so feedback clicks can be scored against the trace.
   */
  readonly metadata?: SlackMessageMetadata | undefined
}

export async function openDirectMessage(
  workspaceId: WorkspaceId,
  userId: string,
  token?: string,
): Promise<SlackDmChannel> {
  const client = await getClient(workspaceId, token)

  try {
    const response = await client.conversations.open({ users: userId })

    if (!response.ok || !response.channel?.id) {
      throw new SlackMessengerError(
        "conversations.open",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }

    return { channelId: response.channel.id }
  } catch (error) {
    throw new SlackMessengerError("conversations.open", error)
  }
}

/**
 * Best-effort plain-text summary pulled from a block kit payload.
 *
 * Slack uses the top-level `text` as the notification / screen-reader fallback
 * for a `blocks` message and warns when it's empty. When a caller supplies only
 * `blocks` we synthesise that fallback from the human-readable text inside the
 * blocks (header / section / context) rather than shipping an empty string.
 */
function fallbackTextFromBlocks(blocks: KnownBlock[] | undefined): string {
  if (!blocks) return ""

  const lines: string[] = []
  for (const block of blocks) {
    if ((block.type === "section" || block.type === "header") && block.text?.text) {
      lines.push(block.text.text)
    }
    if (block.type === "section" && block.fields) {
      for (const field of block.fields) {
        if (field.text) lines.push(field.text)
      }
    }
    if (block.type === "context") {
      for (const element of block.elements) {
        if ("text" in element && element.text) lines.push(element.text)
      }
    }
  }

  return lines.join("\n")
}

/**
 * Post a message to a Slack channel, optionally inside a thread.
 *
 * All posts use the single configured Slack app token by default. Callers can
 * still override the token for testing or future multi-app setups.
 */
export async function postMessage(options: PostMessageOptions): Promise<SlackPostResult> {
  const token = options.token ?? env.SLACK_BOT_TOKEN

  const client = new WebClient(token)
  const text = options.text
    ? markdownToMrkdwn(options.text)
    : fallbackTextFromBlocks(options.blocks)

  try {
    const response = await client.chat.postMessage({
      channel: options.channelId,
      text: text ?? "",
      blocks: options.blocks ?? [],
      ...(options.threadTs ? { thread_ts: options.threadTs, reply_broadcast: false as const } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
    })

    if (!response.ok || !response.ts) {
      throw new SlackMessengerError(
        "chat.postMessage",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }

    return {
      ok: true,
      messageId: response.ts,
    }
  } catch (error) {
    throw new SlackMessengerError("chat.postMessage", error)
  }
}

export interface StreamDirectMessageReplyOptions {
  readonly channelId: string
  readonly threadTs?: string
  readonly chunks: AsyncIterable<string>
  readonly token?: string | undefined
}

export async function streamDirectMessageReply(
  options: StreamDirectMessageReplyOptions,
): Promise<SlackPostResult> {
  const token = options.token ?? env.SLACK_BOT_TOKEN
  const client = new WebClient(token)
  const accumulated: string[] = []
  let streamTs: string | undefined
  let streamFailed = false

  for await (const chunk of options.chunks) {
    accumulated.push(chunk)
    if (streamFailed || chunk.length === 0) {
      continue
    }

    try {
      if (streamTs) {
        const appendResponse = await client.chat.appendStream({
          channel: options.channelId,
          ts: streamTs,
          markdown_text: chunk,
        })
        if (!appendResponse.ok) {
          streamFailed = true
        }
        continue
      }

      const startResponse = await client.chat.startStream({
        channel: options.channelId,
        markdown_text: chunk,
        thread_ts: options.threadTs ?? options.channelId,
      })
      if (!startResponse.ok || !startResponse.ts) {
        streamFailed = true
        continue
      }
      streamTs = startResponse.ts
    } catch {
      streamFailed = true
    }
  }

  const text = accumulated.join("")
  const traceMetadata = clientReplyTraceMetadata(text)

  if (streamFailed || !streamTs) {
    return postMessage({
      channelId: options.channelId,
      text,
      blocks: buildClientFacingReplyBlocks(text),
      ...(options.threadTs ? { threadTs: options.threadTs } : {}),
      token,
      metadata: traceMetadata,
    })
  }

  try {
    const stopResponse = await client.chat.stopStream({
      channel: options.channelId,
      ts: streamTs,
    })
    if (!stopResponse.ok) {
      return postMessage({
        channelId: options.channelId,
        text,
        blocks: buildClientFacingReplyBlocks(text),
        ...(options.threadTs ? { threadTs: options.threadTs } : {}),
        token,
        metadata: traceMetadata,
      })
    }

    try {
      await updateMessage({
        channelId: options.channelId,
        ts: stopResponse.ts ?? streamTs,
        text,
        blocks: buildClientFacingReplyBlocks(text),
        token,
        metadata: traceMetadata,
      })
    } catch (error) {
      console.warn("Slack stream: could not attach feedback buttons", error)
    }

    return {
      ok: true,
      messageId: stopResponse.ts ?? streamTs,
    }
  } catch {
    return postMessage({
      channelId: options.channelId,
      text,
      blocks: buildClientFacingReplyBlocks(text),
      ...(options.threadTs ? { threadTs: options.threadTs } : {}),
      token,
      metadata: traceMetadata,
    })
  }
}

export interface UpdateMessageOptions {
  readonly channelId: string
  /** `ts` of the message to update (its `messageId`). */
  readonly ts: string
  readonly text?: string
  readonly blocks?: KnownBlock[]
  readonly token?: string | undefined
  /** See {@link PostMessageOptions.metadata}. */
  readonly metadata?: SlackMessageMetadata | undefined
}

/**
 * Replace the content of an already-posted message via `chat.update`.
 *
 * Used to retire interactive controls once they no longer apply — e.g. stripping
 * the Approve / Request Edits / Send Back buttons off a review message after the
 * Request has left `InternalReview`, so the message can no longer be re-clicked.
 */
export async function updateMessage(options: UpdateMessageOptions): Promise<void> {
  const token = options.token ?? env.SLACK_BOT_TOKEN

  const client = new WebClient(token)
  const text = options.text
    ? markdownToMrkdwn(options.text)
    : fallbackTextFromBlocks(options.blocks)

  try {
    const response = await client.chat.update({
      channel: options.channelId,
      ts: options.ts,
      text: text ?? "",
      blocks: options.blocks ?? [],
      ...(options.metadata ? { metadata: options.metadata } : {}),
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "chat.update",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }
  } catch (error) {
    throw new SlackMessengerError("chat.update", error)
  }
}

export interface FetchMessageBlocksOptions {
  readonly channelId: string
  /** `ts` of the message to read back (its `messageId`). */
  readonly ts: string
  readonly token?: string | undefined
}

/**
 * Read the current Block Kit blocks of an already-posted message.
 *
 * Used when updating a message must preserve its existing content rather than
 * replace it wholesale — e.g. retiring a review message's buttons while keeping
 * the brief, quote, and PDF context intact. Returns `undefined` when the message
 * can't be read (no blocks, or the bot lacks history scope), so callers can fall
 * back to a simpler update instead of failing.
 */
export async function fetchMessageBlocks(
  options: FetchMessageBlocksOptions,
): Promise<KnownBlock[] | undefined> {
  const token = options.token ?? env.SLACK_BOT_TOKEN
  const client = new WebClient(token)

  try {
    const response = await client.conversations.history({
      channel: options.channelId,
      latest: options.ts,
      limit: 1,
      inclusive: true,
    })
    const blocks = response.messages?.[0]?.blocks
    return (blocks as KnownBlock[] | undefined) ?? undefined
  } catch {
    return undefined
  }
}

export interface OpenViewOptions {
  /** Short-lived `trigger_id` from the interaction payload (expires ~3s). */
  readonly triggerId: string
  /** The modal view to open. */
  readonly view: View
  /** Bot token for the workspace the interaction came from. */
  readonly token: string
}

/**
 * Open a Slack modal in response to an interaction.
 *
 * The `trigger_id` expires within a few seconds of the originating
 * `block_actions` event, so callers must invoke this promptly (before any slow
 * background work) or Slack rejects the open with `expired_trigger_id`.
 */
export async function openView(options: OpenViewOptions): Promise<void> {
  const client = new WebClient(options.token)

  try {
    const response = await client.views.open({
      trigger_id: options.triggerId,
      view: options.view,
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "views.open",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }
  } catch (error) {
    throw new SlackMessengerError("views.open", error)
  }
}

export interface AssistantStatusOptions {
  readonly channelId: string
  /** `thread_ts` of the assistant thread the status attaches to. */
  readonly threadTs: string
  /** Status text, e.g. "is thinking…". An empty string clears the status. */
  readonly status: string
  readonly token?: string | undefined
}

export interface AssistantSuggestedPrompt {
  readonly title: string
  readonly message: string
}

export interface AssistantSuggestedPromptsOptions {
  readonly channelId: string
  readonly prompts: readonly AssistantSuggestedPrompt[]
  readonly token?: string | undefined
}

/**
 * Set the AI app's native loading status on an assistant thread (e.g.
 * "is thinking…") via `assistant.threads.setStatus`.
 *
 * Slack renders this as the agent's own loading indicator — not a message — and
 * clears it automatically when the app posts its reply (or after a ~2 minute
 * timeout). Requires `chat:write`. Callers treat it as best-effort: the status
 * is cosmetic, so a failure (e.g. a surface where the assistant indicator does
 * not apply) must never block the actual reply.
 */
export async function setAssistantStatus(options: AssistantStatusOptions): Promise<void> {
  const token = options.token ?? env.SLACK_BOT_TOKEN

  const client = new WebClient(token)

  try {
    const response = await client.assistant.threads.setStatus({
      channel_id: options.channelId,
      thread_ts: options.threadTs,
      status: options.status,
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "assistant.threads.setStatus",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }
  } catch (error) {
    throw new SlackMessengerError("assistant.threads.setStatus", error)
  }
}

export async function setAssistantSuggestedPrompts(
  options: AssistantSuggestedPromptsOptions,
): Promise<void> {
  const token = options.token ?? env.SLACK_BOT_TOKEN

  const client = new WebClient(token)

  try {
    const response = await client.apiCall("assistant.threads.setSuggestedPrompts", {
      channel_id: options.channelId,
      prompts: [...options.prompts],
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "assistant.threads.setSuggestedPrompts",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }
  } catch (error) {
    throw new SlackMessengerError("assistant.threads.setSuggestedPrompts", error)
  }
}

/**
 * Reply in the thread of the original client message.
 *
 * When the original message was not yet in a thread, `event.threadId` equals
 * `event.messageId`, and Slack starts a new thread from the mention.
 */
export async function sendThreadReply(
  event: SlackDomainEvent,
  text: string,
  options?: { readonly token?: string },
): Promise<SlackPostResult> {
  return postMessage({
    channelId: event.channelId,
    text,
    blocks: buildClientFacingReplyBlocks(text),
    threadTs: event.threadId,
    token: options?.token,
    metadata: clientReplyTraceMetadata(text),
  })
}

/**
 * Send a direct message reply to the user in the original event.
 */
export async function sendDirectMessage(
  event: SlackDomainEvent,
  text: string,
  options?: { readonly token?: string },
): Promise<SlackPostResult> {
  return postMessage({
    channelId: event.channelId,
    text,
    blocks: buildClientFacingReplyBlocks(text),
    token: options?.token,
    metadata: clientReplyTraceMetadata(text),
  })
}

export interface AddReactionOptions {
  readonly channelId: string
  /** `ts` of the message to react to (the triggering message, not the thread root). */
  readonly timestamp: string
  /** Slack emoji name without colons, e.g. `eyes`. */
  readonly name: string
  /** Bot token for the workspace whose message is being reacted to. */
  readonly token: string
}

/**
 * Add an emoji reaction to a specific message as a fast acknowledgement.
 *
 * Gives the user immediate feedback that Agency received their mention / thread
 * reply before the (slower) intake reply lands. Slack's `already_reacted` is
 * treated as success so a retry that re-acks is a harmless no-op; any other
 * failure throws a {@link SlackMessengerError} for the caller to swallow — a
 * missing acknowledgement must never fail the intake turn.
 */
export async function addReaction(options: AddReactionOptions): Promise<void> {
  const client = new WebClient(options.token)

  try {
    const response = await client.reactions.add({
      channel: options.channelId,
      timestamp: options.timestamp,
      name: options.name,
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "reactions.add",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }
  } catch (error) {
    // The message is already acknowledged — nothing more to do.
    if (isAlreadyReactedError(error)) {
      return
    }
    throw new SlackMessengerError("reactions.add", error)
  }
}

/** True when a Slack Web API error reports the reaction is already present. */
function isAlreadyReactedError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "data" in error &&
    typeof (error as { data?: { error?: unknown } }).data?.error === "string" &&
    (error as { data: { error: string } }).data.error === "already_reacted"
  )
}

/**
 * Send an ephemeral message visible only to the user in the original event.
 */
export async function sendEphemeral(
  event: SlackDomainEvent,
  text: string,
): Promise<SlackEphemeralResult> {
  const client = await getClient(event.workspaceId)

  try {
    const response = await client.chat.postEphemeral({
      channel: event.channelId,
      user: event.userId,
      text: markdownToMrkdwn(text),
    })

    if (!response.ok) {
      throw new SlackMessengerError(
        "chat.postEphemeral",
        `Slack response not ok: ${JSON.stringify(response)}`,
      )
    }

    return { ok: true }
  } catch (error) {
    throw new SlackMessengerError("chat.postEphemeral", error)
  }
}
