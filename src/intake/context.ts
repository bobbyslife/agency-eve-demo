/**
 * Intake context gathering.
 *
 * Reads the thread history, a small recent channel window, and relevant Client
 * Memory snippets for the current thread. All Slack-specific calls are isolated
 * here; downstream intake logic receives a plain, serialisable context object.
 */

import type { WebClient } from "@slack/web-api"
import type { EveClient } from "../agents/eve/client"
import { createEveClient } from "../agents/eve/client"
import { findResearchNotesByRequestId } from "../research/notes"
import type {
  ClientId,
  MemorySnippet,
  RequestId,
  ResearchNote,
  SlackDomainEvent,
} from "../shared/types"

/** A single message normalised from Slack for intake reasoning. */
export interface ThreadMessage {
  readonly userId: string
  readonly text: string
  readonly timestamp: string
  readonly isBot: boolean
}

/** The context the Intake Agent uses to decide its next action. */
export interface IntakeContext {
  readonly threadMessages: readonly ThreadMessage[]
  readonly recentChannelMessages: readonly ThreadMessage[]
  readonly memorySnippets: readonly MemorySnippet[]
  /** External Research Notes gathered for this Request in prior turns. */
  readonly researchNotes: readonly ResearchNote[]
}

export interface BuildContextInput {
  readonly event: SlackDomainEvent
  readonly clientId: ClientId
  readonly slackClient: WebClient
  /** Request whose stored Research Notes should enrich the context. */
  readonly requestId?: RequestId
  readonly channelHistoryLimit?: number
  readonly retrieveMemory?: EveClient["invokeMemoryRetrieve"]
}

/**
 * Gather thread history, recent channel messages, and memory for a thread.
 *
 * Slack failures are intentionally surfaced so the caller can decide whether
 * to continue with a degraded context or fail the turn.
 */
export async function buildIntakeContext(input: BuildContextInput): Promise<IntakeContext> {
  const limit = input.channelHistoryLimit ?? 10
  const retrieveMemory = input.retrieveMemory ?? createEveClient().invokeMemoryRetrieve

  const [threadMessages, recentChannelMessages, memorySnippets, researchNotes] = await Promise.all([
    fetchThreadMessages(input.event, input.slackClient),
    fetchRecentChannelMessages(input.event, input.slackClient, limit),
    fetchRelevantMemory(input.event, input.clientId, retrieveMemory),
    input.requestId ? findResearchNotesByRequestId(input.requestId) : Promise.resolve([]),
  ])

  return {
    threadMessages,
    recentChannelMessages,
    memorySnippets,
    researchNotes,
  }
}

async function fetchThreadMessages(
  event: SlackDomainEvent,
  client: WebClient,
): Promise<readonly ThreadMessage[]> {
  const response = await client.conversations.replies({
    channel: event.channelId,
    ts: event.threadId,
    limit: 100,
  })

  if (!response.ok) {
    throw new Error(`Slack conversations.replies failed: ${JSON.stringify(response)}`)
  }

  return normaliseMessages(response.messages)
}

/**
 * Fetch a thread's full history with an explicit bot token, chronological.
 *
 * Used by the self-hosted eve channel, whose transport only carries the single
 * triggering message: without the full thread, details from earlier messages
 * (the original mention, answers given during onboarding) silently drop out of
 * intake and get re-asked. When `threadTs` equals `channelId` the conversation
 * is a plain (unthreaded) DM, so the DM channel history is fetched instead of
 * thread replies — `conversations.replies` needs a message ts, not a channel id.
 */
export async function fetchThreadHistoryWithToken(input: {
  readonly channelId: string
  readonly threadTs: string
  readonly token: string
  readonly limit?: number
}): Promise<readonly ThreadMessage[]> {
  const { WebClient } = await import("@slack/web-api")
  const client = new WebClient(input.token)
  const limit = input.limit ?? 100

  if (input.threadTs === input.channelId) {
    const response = await client.conversations.history({
      channel: input.channelId,
      limit,
    })
    if (!response.ok) {
      throw new Error(`Slack conversations.history failed: ${JSON.stringify(response)}`)
    }
    // History arrives newest-first; intake reads chronologically.
    return normaliseMessages([...(response.messages ?? [])].reverse())
  }

  const response = await client.conversations.replies({
    channel: input.channelId,
    ts: input.threadTs,
    limit,
  })
  if (!response.ok) {
    throw new Error(`Slack conversations.replies failed: ${JSON.stringify(response)}`)
  }
  return normaliseMessages(response.messages)
}

async function fetchRecentChannelMessages(
  event: SlackDomainEvent,
  client: WebClient,
  limit: number,
): Promise<readonly ThreadMessage[]> {
  const response = await client.conversations.history({
    channel: event.channelId,
    latest: event.timestamp,
    limit,
  })

  if (!response.ok) {
    throw new Error(`Slack conversations.history failed: ${JSON.stringify(response)}`)
  }

  return normaliseMessages(response.messages)
}

async function fetchRelevantMemory(
  event: SlackDomainEvent,
  clientId: ClientId,
  retrieveMemory: EveClient["invokeMemoryRetrieve"],
): Promise<readonly MemorySnippet[]> {
  return retrieveMemory(clientId, event.text, 5)
}

function normaliseMessages(messages: unknown): readonly ThreadMessage[] {
  if (!Array.isArray(messages)) {
    return []
  }

  const result: ThreadMessage[] = []
  for (const message of messages) {
    if (typeof message !== "object" || message === null) {
      continue
    }
    const msg = message as Record<string, unknown>

    const userId = extractString(msg, "user") ?? extractString(msg, "bot_id")
    const text = extractString(msg, "text") ?? ""
    const timestamp = extractString(msg, "ts")
    if (!userId || !timestamp) {
      continue
    }

    result.push({
      userId,
      text,
      timestamp,
      isBot: typeof msg["bot_id"] === "string" && msg["bot_id"].length > 0,
    })
  }

  return result
}

function extractString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  if (typeof value === "string" && value.length > 0) {
    return value
  }
  return undefined
}
