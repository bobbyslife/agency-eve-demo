/**
 * Parser for inbound Slack slash commands.
 *
 * Unlike events (`/slack/events`) and interactivity (`/slack/interactivity`),
 * Slack posts a slash command as flat `application/x-www-form-urlencoded`
 * fields with NO `payload` wrapper — `command`, `text`, `team_id`, `user_id`,
 * `channel_id`, `response_url`, `trigger_id`. This module narrows that raw body
 * into a typed {@link SlackSlashCommand} so the command handler never touches
 * `URLSearchParams` directly, mirroring `parseInteractivityBody` in the channel.
 */

import type { KnownBlock } from "@slack/types"

/**
 * Inline JSON reply to a slash command. `ephemeral` keeps the reply visible only
 * to the member who ran the command — no channel-wide noise. `text` is the
 * notification/accessibility fallback for clients that can't render blocks.
 */
export interface SlashCommandResponse {
  readonly response_type: "ephemeral"
  readonly text: string
  readonly blocks: KnownBlock[]
}

/**
 * A verified Slack slash-command invocation, normalised from the urlencoded
 * body. `teamId` is the Slack workspace the command was run in and is the only
 * trusted source of client identity — the client is resolved from it
 * server-side, never from `text` (clientId is bound server-side).
 */
export interface SlackSlashCommand {
  /** The invoked command including the leading slash, e.g. `/requests`. */
  readonly command: string
  /** Free-text typed after the command (may be empty). */
  readonly text: string
  /** Slack workspace/team id (`T…`) the command was invoked in. */
  readonly teamId: string
  /** Slack user id (`U…`) who ran the command. */
  readonly userId: string
  /** Channel id (`C…`/`D…`) the command was invoked from. */
  readonly channelId: string
  /** Per-invocation URL for posting a delayed response (valid ~30 min). */
  readonly responseUrl: string
  /** Short-lived trigger id for opening a modal (expires ~3s). */
  readonly triggerId: string
}

/**
 * Parse a verified slash-command body into a {@link SlackSlashCommand}.
 *
 * Returns `null` when the body is missing the fields that identify the command
 * and its origin (`command`, `team_id`, `user_id`); those are the minimum
 * needed to resolve a client and route the request.
 */
export function parseSlashCommand(rawBody: string): SlackSlashCommand | null {
  const params = new URLSearchParams(rawBody)

  const command = params.get("command")
  const teamId = params.get("team_id")
  const userId = params.get("user_id")
  if (!command || !teamId || !userId) {
    return null
  }

  return {
    command,
    text: params.get("text") ?? "",
    teamId,
    userId,
    channelId: params.get("channel_id") ?? "",
    responseUrl: params.get("response_url") ?? "",
    triggerId: params.get("trigger_id") ?? "",
  }
}
