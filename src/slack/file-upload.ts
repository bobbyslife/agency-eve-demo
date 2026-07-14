/**
 * Slack file upload helper.
 *
 * Wraps Slack's modern three-step external upload flow so that backend modules
 * can attach a PDF (or any file buffer) to a channel thread without importing
 * WebClient details directly.
 */

import { WebClient } from "@slack/web-api"
import type { FilesCompleteUploadExternalArguments } from "@slack/web-api/dist/types/request/files.js"
import { env } from "../env"
import { SlackMessengerError } from "./messenger"

export interface UploadFileToThreadInput {
  readonly channelId: string
  /**
   * Thread to attach the file to. Omit to post the file at the channel root
   * (e.g. delivering a quote PDF in response to a slash-command button, which
   * has no thread to reply into).
   */
  readonly threadTs?: string
  readonly filename: string
  readonly contentType: string
  readonly buffer: Buffer
  readonly initialComment?: string
  readonly token?: string
}

export interface UploadFileToThreadResult {
  readonly fileIds: readonly string[]
}

/**
 * Upload one file to a Slack channel/thread using the external upload flow.
 */
export async function uploadFileToThread(
  input: UploadFileToThreadInput,
): Promise<UploadFileToThreadResult> {
  const token = input.token ?? env.SLACK_BOT_TOKEN
  if (!token) {
    throw new Error(
      "SLACK_BOT_TOKEN is not set. Deployed Slack auth runs through Vercel Connect; " +
        "SLACK_BOT_TOKEN is only needed by the legacy/local Hono transport.",
    )
  }

  const client = new WebClient(token)

  const getUrl = await client.files.getUploadURLExternal({
    filename: input.filename,
    length: input.buffer.byteLength,
  })

  if (!getUrl.ok || typeof getUrl.upload_url !== "string" || typeof getUrl.file_id !== "string") {
    throw new SlackMessengerError(
      "files.getUploadURLExternal",
      `Slack response not ok: ${JSON.stringify(getUrl)}`,
    )
  }

  const uploadResponse = await fetch(getUrl.upload_url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/octet-stream",
    },
    body: input.buffer,
  })

  if (!uploadResponse.ok) {
    throw new SlackMessengerError(
      "files.uploadExternal",
      `Slack upload POST returned HTTP ${uploadResponse.status}`,
    )
  }

  const completeBody: FilesCompleteUploadExternalArguments = {
    files: [{ id: getUrl.file_id, title: input.filename }],
    channel_id: input.channelId,
    // Thread under a message when given; omit entirely to post at the channel
    // root (e.g. a quote PDF delivered in response to a slash-command button).
    ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
    ...(input.initialComment ? { initial_comment: input.initialComment } : {}),
  }

  const complete = await client.files.completeUploadExternal(completeBody)
  if (!complete.ok) {
    throw new SlackMessengerError(
      "files.completeUploadExternal",
      `Slack response not ok: ${JSON.stringify(complete)}`,
    )
  }

  return { fileIds: [getUrl.file_id] }
}
