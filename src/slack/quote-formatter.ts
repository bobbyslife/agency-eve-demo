/**
 * Block Kit formatter for the `/quote` slash-command reply.
 *
 * Renders the active Quotes the invoker may fetch, each with a link button that
 * opens that Quote's public page (see `src/quote/page/render.ts`) — the
 * client-facing replacement for the Quote PDF. The button is a Slack URL button,
 * so the click opens the page directly in the browser; there is no PDF to
 * (re)generate or upload.
 *
 * Mirrors the block-building style of `request-status-formatter.ts`
 * (header / section / actions / context / divider).
 */

import type { KnownBlock } from "@slack/types"
import { quotePageUrl } from "../quote/page/url"
import type { RequestStatus } from "../shared/types"

/**
 * `action_id` on the "View quote" link button. It opens a URL, so the
 * interactivity planner only needs to ack it (no server-side action); the
 * constant lives here next to the block that emits it so the two cannot drift.
 */
export const VIEW_QUOTE_ACTION = "view_quote"

// PDF delivery is retired: the `/quote` button now links to the public Quote
// page instead of (re)generating and uploading a PDF. The old "Get the PDF"
// action (`get_quote_pdf`) and its handler (`src/handlers/quote-pdf-action.ts`)
// are no longer wired in (see agent/channels/slack-self-hosted.ts).

/**
 * One fetchable Quote: a Quote joined back to its Request (for a human label and
 * status) and, for the admin listing, the owning Client's name.
 */
export interface QuoteListItem {
  readonly quoteId: string
  readonly requestId: string
  readonly status: RequestStatus
  /** Brief goal, when a Brief has been captured for this Request. */
  readonly goal?: string | null
  /** Brief service category, used as a fallback label. */
  readonly serviceCategory?: string | null
  /** Owning Client's name; present only in the admin (cross-client) listing. */
  readonly clientName?: string | null
}

/**
 * Client-facing label + emoji for each lifecycle status, matching the
 * `/requests` reply so a member sees consistent wording across commands.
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

/** Human label for a Quote line: its Request's goal, else service category, else id. */
function quoteLabel(item: QuoteListItem): string {
  const goal = item.goal?.trim()
  if (goal) {
    return goal
  }
  const category = item.serviceCategory?.trim()
  if (category) {
    return category
  }
  return `Request ${item.requestId.slice(0, 8)}`
}

/**
 * Build the ephemeral `/quote` reply listing fetchable Quotes.
 *
 * An empty list yields a friendly empty-state. Otherwise each Quote becomes a
 * section (label + status, plus the Client name in the admin listing) followed
 * by a "View quote" link button, separated by dividers. `isAdmin` only
 * changes the header copy and whether the Client name is shown.
 */
export function formatQuoteListBlocks(
  items: readonly QuoteListItem[],
  isAdmin = false,
): KnownBlock[] {
  if (items.length === 0) {
    return [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: isAdmin
            ? "There are no active quotes to fetch right now."
            : "You don't have any active quotes yet. Mention *@Agency* in a channel to start a request.",
        },
      },
    ]
  }

  const blocks: KnownBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: isAdmin ? `Active quotes (${items.length})` : `Your quotes (${items.length})`,
        emoji: true,
      },
    },
  ]

  for (const item of items) {
    const display = STATUS_DISPLAY[item.status]
    const clientPrefix = isAdmin && item.clientName ? `${item.clientName} · ` : ""
    blocks.push({ type: "divider" })
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${clientPrefix}${quoteLabel(item)}*\n${display.emoji} ${display.label}`,
      },
      accessory: {
        type: "button",
        action_id: VIEW_QUOTE_ACTION,
        text: { type: "plain_text", text: "🔗 View quote", emoji: true },
        url: quotePageUrl(item.quoteId),
        value: item.quoteId,
      },
    })
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: "Each link opens the live quote page — the same view your client sees.",
      },
    ],
  })

  return blocks
}
