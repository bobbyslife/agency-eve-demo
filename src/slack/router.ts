/**
 * Slack Event Router — boundary between Slack payloads and Agency domain events.
 *
 * This module owns all Slack-specific parsing. Downstream modules receive only
 * the platform-agnostic `SlackDomainEvent` defined in src/shared/types.ts.
 */

import type { SlackDomainEvent, WorkspaceId } from "../shared/types"
import { WorkspaceId as makeWorkspaceId } from "../shared/types"
import type { SlackEvent, SlackEventPayload, SlackMessageEvent } from "./types"

/**
 * Options for {@link parseSlackEvent}.
 *
 * `botUserId` switches the parser into ADR-0007 single-stream mode: with the
 * self-owned app there are no `app_mention` events, only `message.*` history,
 * so a message counts as a mention iff its text contains `<@botUserId>`. When
 * omitted (the legacy Connect/Hono path), the parser falls back to detecting
 * the dedicated `app_mention` event type.
 */
export interface ParseSlackEventOptions {
  /** Slack user id of the installed bot, captured at install time. */
  readonly botUserId?: string
}

/**
 * Why {@link interpretSlackEvent} intentionally produced no domain event.
 *
 * These are routine, expected deliveries — not errors. The dominant case is
 * `bot_authored`: Slack echoes Agency's own thread replies back over
 * `message.*` history, and we drop them so the agent never loops on its own
 * posts. Callers should log these at a low level, not as warnings.
 */
export type SlackEventIgnoreReason = "bot_authored" | "unsupported_subtype"

/**
 * Why {@link interpretSlackEvent} could not parse a payload it was expected to.
 *
 * These signal a genuinely malformed or unexpected delivery (missing structure
 * Slack normally guarantees) and are worth a warning so real problems are not
 * masked by routine bot-echo noise.
 */
export type SlackEventParseFailure =
  | "not_event_callback"
  | "missing_event"
  | "missing_workspace"
  | "missing_channel"
  | "missing_timestamp"
  | "missing_user"

/**
 * Outcome of interpreting a raw Slack payload:
 * - `event` — a supported message Agency should act on.
 * - `ignored` — a payload we deliberately skip (bot echo, edit/join subtype,
 *   empty assistant-pane root); routine, log quietly.
 * - `unparseable` — a payload missing structure Slack normally guarantees;
 *   unexpected, log as a warning.
 */
export type SlackEventInterpretation =
  | { readonly outcome: "event"; readonly event: SlackDomainEvent }
  | { readonly outcome: "ignored"; readonly reason: SlackEventIgnoreReason }
  | { readonly outcome: "unparseable"; readonly reason: SlackEventParseFailure }

/**
 * Interpret a raw Slack Events API event callback payload.
 *
 * Distinguishes a supported domain event from the two reasons we produce none:
 * an intentional skip (`ignored`) versus a malformed delivery (`unparseable`).
 * URL verification payloads are handled separately by the HTTP handler and do
 * not flow here. Use {@link parseSlackEvent} when only the event-or-nothing
 * result matters.
 */
export function interpretSlackEvent(
  payload: SlackEventPayload,
  options: ParseSlackEventOptions = {},
): SlackEventInterpretation {
  if (payload.type !== "event_callback") {
    return { outcome: "unparseable", reason: "not_event_callback" }
  }

  const event = payload.event
  if (!event || typeof event !== "object") {
    return { outcome: "unparseable", reason: "missing_event" }
  }

  // Drop bot-authored messages so the agent never replies to itself. This is the
  // common case — Slack echoes Agency's own thread replies back over history.
  if (typeof event.bot_id === "string" && event.bot_id.length > 0) {
    return { outcome: "ignored", reason: "bot_authored" }
  }

  // Fall back to the wrapper's `team_id` when the event omits its own team
  // (single-stream `message.*` events sometimes carry only the top-level id).
  const workspaceId =
    extractWorkspaceId(event) ??
    (typeof payload.team_id === "string" && payload.team_id.length > 0
      ? makeWorkspaceId(payload.team_id)
      : null)
  if (!workspaceId) {
    return { outcome: "unparseable", reason: "missing_workspace" }
  }

  const channelId = event.channel
  const ts = event.ts
  const userId = event.user
  if (typeof channelId !== "string" || channelId.length === 0) {
    return { outcome: "unparseable", reason: "missing_channel" }
  }
  if (typeof ts !== "string" || ts.length === 0) {
    return { outcome: "unparseable", reason: "missing_timestamp" }
  }
  if (typeof userId !== "string" || userId.length === 0) {
    return { outcome: "unparseable", reason: "missing_user" }
  }

  // Drop message subtypes (edits, joins, file shares…).
  const subtype = typeof event["subtype"] === "string" ? event["subtype"] : ""
  if (subtype.length > 0) {
    return { outcome: "ignored", reason: "unsupported_subtype" }
  }

  const hasExplicitThread = typeof event.thread_ts === "string" && event.thread_ts.length > 0
  const threadTs = hasExplicitThread ? (event.thread_ts as string) : ts
  const text = typeof event.text === "string" ? event.text : ""
  const timestamp =
    typeof event.event_ts === "string" && event.event_ts.length > 0 ? event.event_ts : ts

  const kind = deriveEventKind(event, options.botUserId)
  // A plain top-level DM has no thread and is anchored on the DM channel so
  // multi-turn DMs continue as one Request. An assistant-pane message is threaded
  // (thread_ts present); anchor it on the thread root so each assistant
  // conversation is its own Request and replies thread back into the pane.
  const threadId =
    kind === "slack.direct_message" ? (hasExplicitThread ? threadTs : channelId) : threadTs

  return {
    outcome: "event",
    event: {
      kind,
      workspaceId,
      channelId,
      channelType: event.channel_type === "im" ? "im" : "channel",
      threadId,
      messageId: ts,
      userId,
      text,
      timestamp,
    },
  }
}

/**
 * Parse a raw Slack Events API event callback payload into a domain event.
 *
 * Returns `null` when the payload is missing required fields, is not an
 * event callback, is bot-authored (`bot_id`) or a message subtype
 * (edits/deletes/joins), or is not a supported event type. URL verification
 * payloads are handled separately by the HTTP handler and do not flow here.
 * Callers that need to distinguish a deliberate skip from a malformed payload
 * (e.g. to choose a log level) should use {@link interpretSlackEvent} instead.
 */
export function parseSlackEvent(
  payload: SlackEventPayload,
  options: ParseSlackEventOptions = {},
): SlackDomainEvent | null {
  const interpretation = interpretSlackEvent(payload, options)
  return interpretation.outcome === "event" ? interpretation.event : null
}

function deriveEventKind(
  event: SlackMessageEvent,
  botUserId: string | undefined,
): SlackDomainEvent["kind"] {
  // A DM is always direct, even if its text happens to mention the bot.
  if (event.channel_type === "im") {
    return "slack.direct_message"
  }
  if (isMentionEvent(event, botUserId)) {
    return "slack.mention"
  }
  return "slack.thread.reply"
}

/**
 * In single-stream mode (`botUserId` provided) a mention is any message whose
 * text addresses the bot via `<@botUserId>`; without it, fall back to the
 * legacy dedicated `app_mention` event type.
 */
function isMentionEvent(event: SlackMessageEvent, botUserId: string | undefined): boolean {
  if (botUserId) {
    return typeof event.text === "string" && event.text.includes(`<@${botUserId}>`)
  }
  return event.type === "app_mention"
}

function extractWorkspaceId(event: SlackEvent): WorkspaceId | null {
  const team = event.team
  if (typeof team === "string" && team.length > 0) {
    return makeWorkspaceId(team)
  }
  if (
    team &&
    typeof team === "object" &&
    "id" in team &&
    typeof team["id"] === "string" &&
    team["id"].length > 0
  ) {
    return makeWorkspaceId(team["id"])
  }
  return null
}
