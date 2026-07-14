/**
 * Format the internal review message for the Propaganda Workspace.
 */

import type { KnownBlock } from "@slack/types"
import { quotePageUrl } from "../quote/page/url"
import type { CorpusRetrievalResult } from "../quote/retrieve"
import type { Brief, Quote } from "../shared/types"

/**
 * `action_id` on the admin "View quote page" link button. It's a URL button, so
 * the interactivity planner only acks it (no server-side action). Exported so the
 * planner can recognise and ignore it.
 */
export const VIEW_QUOTE_PAGE_ACTION = "view_quote_page"

export interface ReviewMessageInput {
  readonly requestId: string
  /** Human-readable name of the Client (company) the Request belongs to. */
  readonly clientName: string
  /** Human-readable name of the person who opened the Request. */
  readonly requester: string
  readonly brief: Brief
  readonly quotes: readonly Quote[]
  readonly corpus: CorpusRetrievalResult
}

function formatBriefSection(brief: Brief): string {
  const lines = [
    brief.goal ? `*Goal:* ${brief.goal}` : "",
    brief.serviceCategory ? `*Service category:* ${brief.serviceCategory}` : "",
    brief.deliverables ? `*Deliverables:* ${brief.deliverables}` : "",
    brief.deadline ? `*Deadline:* ${brief.deadline}` : "",
    brief.budgetSignal ? `*Budget signal:* ${brief.budgetSignal}` : "",
    brief.references?.length ? `*References:* ${brief.references.join(", ")}` : "",
    brief.constraints?.length ? `*Constraints:* ${brief.constraints.join(", ")}` : "",
  ]
  return lines.filter(Boolean).join("\n") || "_(lean brief)_"
}

function formatPastQuotesSummary(corpus: CorpusRetrievalResult): string {
  if (corpus.pastQuotes.length === 0) {
    return "_No relevant Past Quotes found._"
  }

  return corpus.pastQuotes
    .map(
      (q, i) =>
        `${i + 1}. ${q.scopeSummary}\n   *Price:* ${q.finalPrice} | *Timeline:* ${q.timeline}\n   *Tags:* ${q.tags.join(", ")}`,
    )
    .join("\n\n")
}

/**
 * Compact, one-line-per-tier price summary for the admin. The full scope and
 * deliverables live on the client-facing quote page (linked below); this is
 * just enough to triage without opening it. Falls back to the single `price`
 * when no tiers exist.
 */
function formatTierSummary(quote: Quote): string {
  if (quote.tiers.length === 0) {
    return `*Quote options* (full scope on the quote page)\n• ${quote.price} · ${quote.timeline}`
  }

  const lines = quote.tiers.map((t) => `• *${t.name}* — ${t.price} · ${t.timeline}`).join("\n")
  return `*Quote options* (full scope on the quote page)\n${lines}`
}

/**
 * Quote section shown to the admin. The client-facing scope and pricing live on
 * the linked quote page, so the message carries only a compact tier price
 * summary plus the internal-only notes — assumptions and uncertainty — that must
 * never reach the client.
 */
function formatQuoteSection(quote: Quote): string {
  const lines = [formatTierSummary(quote)]

  lines.push(
    `*Assumptions* _(internal — not on the client quote page)_\n${
      quote.assumptions.map((a) => `• ${a}`).join("\n") || "_(none)_"
    }`,
  )

  if (quote.uncertainty && quote.uncertainty.length > 0) {
    lines.push(
      `*Uncertainty* _(internal — not on the client quote page)_\n${quote.uncertainty
        .map((u) => `• ${u}`)
        .join("\n")}`,
    )
  }

  if (quote.internalNote && quote.internalNote.length > 0) {
    lines.push(`*Internal note* _(not sent to the client)_\n> ${quote.internalNote}`)
  }

  return lines.join("\n\n")
}

/**
 * Slack rejects a `chat.postMessage` with `invalid_blocks` if any section
 * block's text exceeds 3000 characters. Quote scope/assumptions and the Past
 * Quotes summary are LLM- and corpus-driven, so their length is unbounded —
 * clamp every section's mrkdwn text to keep the whole message postable.
 */
const SLACK_SECTION_TEXT_LIMIT = 3000

function clampSectionTextLimits(blocks: KnownBlock[]): KnownBlock[] {
  for (const block of blocks) {
    if (
      block.type === "section" &&
      block.text &&
      block.text.text.length > SLACK_SECTION_TEXT_LIMIT
    ) {
      const marker = "\n… (truncated)"
      block.text.text = `${block.text.text.slice(0, SLACK_SECTION_TEXT_LIMIT - marker.length)}${marker}`
    }
  }
  return blocks
}

function quoteBlocks(quote: Quote): KnownBlock[] {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Quote: ${quote.id}*\n${formatQuoteSection(quote)}`,
      },
    },
    {
      type: "actions",
      elements: [
        {
          // Link button — opens the client-facing quote page (what the client
          // sees) so admins can preview before approving. URL buttons don't run
          // a server action; Slack just opens the link.
          type: "button",
          action_id: "view_quote_page",
          text: {
            type: "plain_text",
            text: "🔗 View quote page",
          },
          url: quotePageUrl(quote.id),
          value: quote.id,
        },
        {
          type: "button",
          action_id: "approve",
          text: {
            type: "plain_text",
            text: "Approve",
          },
          style: "primary",
          value: quote.id,
        },
        {
          type: "button",
          action_id: "internal_note",
          text: {
            type: "plain_text",
            text: "Internal note",
          },
          value: quote.id,
        },
        {
          type: "button",
          action_id: "request_edits",
          text: {
            type: "plain_text",
            text: "Request Edits",
          },
          value: quote.id,
        },
        {
          type: "button",
          action_id: "send_back",
          text: {
            type: "plain_text",
            text: "Send Back for Client Info",
          },
          style: "danger",
          value: quote.id,
          confirm: {
            title: { type: "plain_text", text: "Send back for client info?" },
            text: {
              type: "mrkdwn",
              text: "This reopens the client thread to collect more information before re-quoting.",
            },
            confirm: { type: "plain_text", text: "Send Back" },
            deny: { type: "plain_text", text: "Cancel" },
          },
        },
      ],
    },
  ]
}

export function formatReviewBlocks(input: ReviewMessageInput): KnownBlock[] {
  const { requestId, clientName, requester, brief, quotes, corpus } = input

  const blocks: KnownBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: "Review Quotes",
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Client:* ${clientName}\n*Requested by:* ${requester}\n*Request:* ${requestId}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Brief*\n${formatBriefSection(brief)}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Past Quotes*\n${formatPastQuotesSummary(corpus)}`,
      },
    },
    {
      type: "divider",
    },
  ]

  for (const quote of quotes) {
    blocks.push(...quoteBlocks(quote))
    blocks.push({ type: "divider" })
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: "Open *View quote page* on any option to preview exactly what the client sees. *Internal note* and *Request Edits* open a dialog; *Approve* confirms and sends the standard next-step message.",
      },
    ],
  })

  return clampSectionTextLimits(blocks)
}
