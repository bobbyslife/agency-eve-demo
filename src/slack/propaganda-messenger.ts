/**
 * Propaganda Workspace messenger.
 *
 * Posts structured internal review messages to the configured Propaganda review
 * channel. The channel is identified by `PROPAGANDA_REVIEW_CHANNEL_ID` and lives
 * inside the Propaganda Workspace (`PROPAGANDA_WORKSPACE_ID`).
 */

import type { KnownBlock, View } from "@slack/types"
import { env } from "../env"
import { WorkspaceId } from "../shared/types"
import { uploadFileToThread } from "./file-upload"
import {
  fetchMessageBlocks,
  getSlackTokenForWorkspace,
  openView,
  postMessage,
  SlackMessengerError,
  updateMessage,
} from "./messenger"

export interface ReviewThreadRef {
  readonly channelId: string
  readonly threadId: string
  readonly messageId: string
}

function getReviewChannelId(): string {
  const channelId = env.PROPAGANDA_REVIEW_CHANNEL_ID
  if (!channelId) {
    throw new SlackMessengerError("review channel", "PROPAGANDA_REVIEW_CHANNEL_ID is not set")
  }
  return channelId
}

/**
 * Resolve the bot token used to post into the Propaganda review channel.
 *
 * In the self-hosted multi-workspace app (ADR-0007) there is no single shared
 * bot token: each workspace has its own install token. The default `postMessage`
 * token (`SLACK_BOT_TOKEN`) belongs to a client-facing install and cannot post
 * into the Propaganda Workspace's review channel — doing so silently fails the
 * Brief → Quote → admin-review handoff. So the review channel must use the
 * Propaganda Workspace's own bot token, resolved from the OAuth install store by
 * `PROPAGANDA_WORKSPACE_ID` exactly like every other workspace.
 *
 * Throws a clear error when the workspace id is unset or the app is not installed
 * there, so the misconfiguration surfaces instead of producing a no-op post.
 */
async function getReviewBotToken(): Promise<string> {
  const workspaceId = env.PROPAGANDA_WORKSPACE_ID
  if (!workspaceId) {
    throw new SlackMessengerError(
      "review channel",
      "PROPAGANDA_WORKSPACE_ID is not set; cannot resolve the Propaganda Workspace bot token",
    )
  }

  const token = await getSlackTokenForWorkspace(WorkspaceId(workspaceId))
  if (!token) {
    throw new SlackMessengerError(
      "review channel",
      `No Slack install on record for the Propaganda Workspace (${workspaceId}); install Agency there so its bot token can post admin reviews`,
    )
  }

  return token
}

/**
 * Post a review message as a top-level message in the Propaganda review channel.
 */
export async function sendReviewMessage(blocks: readonly KnownBlock[]): Promise<ReviewThreadRef> {
  const channelId = getReviewChannelId()
  const token = await getReviewBotToken()

  const result = await postMessage({
    channelId,
    blocks: [...blocks],
    token,
  })

  return {
    channelId,
    threadId: result.messageId,
    messageId: result.messageId,
  }
}

/**
 * Retire a resolved review message's action buttons while keeping its content.
 *
 * Once a Request leaves `InternalReview` (approved, sent back, etc.) the
 * Approve / Request Edits / Send Back buttons no longer apply, but Slack keeps
 * them clickable on the posted message forever. We read the message back, drop
 * its `actions` block(s) so a stale click is impossible, and append a status
 * line — so the full brief / quote / context the admin reviewed stays visible
 * instead of collapsing to a one-line banner.
 *
 * If the message can't be read back (e.g. the bot lacks history scope), we fall
 * back to replacing it with just the status banner, which still removes the
 * buttons.
 */
export async function resolveReviewMessage(
  thread: ReviewThreadRef,
  resolutionText: string,
): Promise<void> {
  const token = await getReviewBotToken()

  const existing = await fetchMessageBlocks({
    channelId: thread.channelId,
    ts: thread.messageId,
    token,
  })

  const statusBlock: KnownBlock = {
    type: "section",
    text: { type: "mrkdwn", text: resolutionText },
  }

  const preserved = (existing ?? []).filter((block) => block.type !== "actions")
  const blocks: KnownBlock[] =
    preserved.length > 0 ? [...preserved, { type: "divider" }, statusBlock] : [statusBlock]

  await updateMessage({
    channelId: thread.channelId,
    ts: thread.messageId,
    text: resolutionText,
    blocks,
    token,
  })
}

/**
 * Post a short notice as a threaded reply under an existing review message.
 *
 * Review buttons run their work in the background after Slack's 3s ack window,
 * so when an action is a no-op (stale click) or fails, the admin otherwise sees
 * nothing happen. This posts that feedback into the review thread using the
 * Propaganda Workspace's own bot token, the same one that posted the review.
 */
export async function postReviewThreadNotice(thread: ReviewThreadRef, text: string): Promise<void> {
  const token = await getReviewBotToken()
  await postMessage({
    channelId: thread.channelId,
    threadTs: thread.threadId,
    text,
    token,
  })
}

export interface ReviewFileUpload {
  readonly thread: ReviewThreadRef
  readonly filename: string
  readonly contentType: string
  readonly buffer: Buffer
  readonly initialComment?: string
}

/**
 * Attach a file to an existing review thread in the Propaganda review channel.
 *
 * Uses the Propaganda Workspace's own bot token (the same one that posts the
 * review message), since the review channel lives in that workspace and the
 * default `SLACK_BOT_TOKEN` belongs to a client-facing install that cannot
 * upload there.
 */
export async function uploadReviewFile(input: ReviewFileUpload): Promise<void> {
  const token = await getReviewBotToken()
  await uploadFileToThread({
    channelId: input.thread.channelId,
    threadTs: input.thread.threadId,
    filename: input.filename,
    contentType: input.contentType,
    buffer: input.buffer,
    token,
    ...(input.initialComment ? { initialComment: input.initialComment } : {}),
  })
}

/**
 * Open a review modal (Approve / Request Edits) in the Propaganda Workspace.
 *
 * Interactivity from the review message originates in the Propaganda Workspace,
 * so the modal is opened with that workspace's own bot token — the same token
 * used to post the review message.
 */
export async function openReviewModal(triggerId: string, view: View): Promise<void> {
  const token = await getReviewBotToken()
  await openView({ triggerId, view, token })
}
