/**
 * Block Kit formatter for the "my active requests" slash-command reply.
 *
 * Renders a client's open Requests with a human-readable status, the channel
 * the Request lives in, and when it last moved. Mirrors the block-building
 * style of `src/review/formatter.ts` (header / section / context / divider).
 */

import type { KnownBlock } from "@slack/types"
import type { RequestStatus } from "../shared/types"

/**
 * One row in the status reply: a Request joined with its Brief, when present,
 * so the line can be labelled by the client's stated goal rather than a UUID.
 */
export interface RequestStatusItem {
  readonly id: string
  readonly status: RequestStatus
  readonly channelId: string
  readonly updatedAt: Date
  /** Brief goal, when a Brief has been captured for this Request. */
  readonly goal?: string | null
  /** Brief service category, used as a fallback label. */
  readonly serviceCategory?: string | null
}

/**
 * Client-facing label + emoji for each lifecycle status. Internal status names
 * (e.g. `DraftingQuote`, `InternalReview`) are deliberately softened here so the
 * client sees "what's happening" rather than Agency's pipeline vocabulary.
 */
const STATUS_DISPLAY: Record<RequestStatus, { emoji: string; label: string }> = {
  Mentioned: { emoji: "🆕", label: "New" },
  Researching: { emoji: "🔍", label: "Researching" },
  Clarifying: { emoji: "❓", label: "Clarifying details" },
  BriefConfirmed: { emoji: "📋", label: "Brief confirmed" },
  DraftingQuote: { emoji: "✍️", label: "Preparing your quote" },
  InternalReview: { emoji: "🧐", label: "In review" },
  NeedsClientInfo: { emoji: "✋", label: "Needs your input" },
  ApprovedNextStep: { emoji: "✅", label: "Approved — next step" },
  SentToClient: { emoji: "📤", label: "Sent to you" },
  Closed: { emoji: "🔒", label: "Closed" },
}

/** Human label for a Request line: its goal, else service category, else id. */
function requestLabel(item: RequestStatusItem): string {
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
 * Build the ephemeral status reply for a client's active Requests.
 *
 * An empty list yields a friendly prompt to start one; otherwise each Request
 * becomes a section (label + status + channel) followed by a context line with
 * the last-updated time, separated by dividers.
 */
export function formatRequestStatusBlocks(items: readonly RequestStatusItem[]): KnownBlock[] {
  if (items.length === 0) {
    return [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: "You don't have any active requests right now. Mention *@Agency* in a channel to start one.",
        },
      },
    ]
  }

  const blocks: KnownBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `Your active requests (${items.length})`,
        emoji: true,
      },
    },
  ]

  for (const item of items) {
    const display = STATUS_DISPLAY[item.status]
    blocks.push({ type: "divider" })
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${requestLabel(item)}*\n${display.emoji} ${display.label} · in <#${item.channelId}>`,
      },
    })
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: formatUpdated(item.updatedAt) }],
    })
  }

  return blocks
}
