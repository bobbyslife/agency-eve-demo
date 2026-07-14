/**
 * Block Kit formatter for the admin/vendor `/pipeline` slash-command reply.
 *
 * Unlike the client-facing `/requests` reply (request-status-formatter.ts), this
 * is cross-client and uses Agency's real pipeline vocabulary — the audience is
 * Propaganda admins (and, later, vendors) working from their configured review
 * channel, so each line carries the Client name and the literal lifecycle status
 * rather than a softened, client-friendly label.
 */

import type { KnownBlock } from "@slack/types"
import type { RequestStatus } from "../shared/types"

/**
 * One pipeline row: a Request joined with its Client and Brief (when present),
 * so admins see which Client the Request belongs to and what it is about.
 */
export interface PipelineItem {
  readonly id: string
  readonly status: RequestStatus
  readonly channelId: string
  readonly updatedAt: Date
  /** Client (company) name the Request belongs to. */
  readonly clientName: string
  /** Brief goal, when a Brief has been captured. */
  readonly goal?: string | null
  /** Brief service category, used as a fallback label. */
  readonly serviceCategory?: string | null
}

/**
 * Status → emoji using Agency's real lifecycle names. `InternalReview` gets a
 * bell since it is the state actively waiting on a Propaganda admin.
 */
const STATUS_EMOJI: Record<RequestStatus, string> = {
  Mentioned: "🆕",
  Researching: "🔍",
  Clarifying: "❓",
  BriefConfirmed: "📋",
  DraftingQuote: "✍️",
  InternalReview: "🔔",
  NeedsClientInfo: "✋",
  ApprovedNextStep: "✅",
  SentToClient: "📤",
  Closed: "🔒",
}

/** Human label for a pipeline line: its goal, else service category, else id. */
function requestLabel(item: PipelineItem): string {
  const goal = item.goal?.trim()
  if (goal) {
    return goal
  }
  const category = item.serviceCategory?.trim()
  if (category) {
    return category
  }
  return `Request ${item.id.slice(0, 8)}`
}

/**
 * Render a Slack `<!date…>` token so each member sees the last-updated time in
 * their own timezone, with a plain fallback for surfaces that can't expand it.
 */
function formatUpdated(updatedAt: Date): string {
  const unix = Math.floor(updatedAt.getTime() / 1000)
  const fallback = updatedAt.toISOString().slice(0, 10)
  return `<!date^${unix}^updated {date_short} at {time}|updated ${fallback}>`
}

/**
 * Build the ephemeral pipeline reply for active Requests across all Clients.
 *
 * An empty list yields a quiet "nothing in the pipeline" note; otherwise each
 * Request becomes a section (Client + label + status + channel) followed by a
 * context line with the last-updated time, separated by dividers.
 */
export function formatPipelineBlocks(items: readonly PipelineItem[]): KnownBlock[] {
  if (items.length === 0) {
    return [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: "There are no active requests in the pipeline right now.",
        },
      },
    ]
  }

  const blocks: KnownBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `Pipeline — active requests (${items.length})`,
        emoji: true,
      },
    },
  ]

  for (const item of items) {
    blocks.push({ type: "divider" })
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${item.clientName}* — ${requestLabel(item)}\n${STATUS_EMOJI[item.status]} ${item.status} · in <#${item.channelId}>`,
      },
    })
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: formatUpdated(item.updatedAt) }],
    })
  }

  return blocks
}
