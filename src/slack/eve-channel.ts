/**
 * Bridge between eve's Slack channel and the Intake orchestrator.
 *
 * The deployed agent receives Slack events through the self-hosted Slack app
 * channel (`agent/channels/slack-self-hosted.ts`). That channel calls
 * `runChannelIntake`, which resolves the Client + Request, then drives the same
 * `runIntake` state machine the local Hono server uses — only the Slack
 * transport differs: replies post with the workspace bot token resolved from
 * the OAuth install store.
 */

import { createEveClient } from "../agents/eve/client"
import { type ClientFollowUpInput, routeClientFollowUp } from "../client-messenger/followup"
import { getClientOnboardingStatus, markClientOnboardingCompleted } from "../clients/onboarding"
import { resolveClientWorkspace } from "../handlers/mention"
import { createIntakeDependencies, type RunIntakeInput, runIntake } from "../intake/agent"
import type { IntakeContext, ThreadMessage } from "../intake/context"
import {
  type CreateRequestInput,
  createRequest,
  getRequestById,
  getRequestByThread,
} from "../lifecycle/manager"
import type { ClientId, MemorySnippet, SlackDomainEvent } from "../shared/types"
import { WorkspaceId } from "../shared/types"
import { type ThreadLockKey, withThreadTurnLock } from "./thread-lock"

export interface ChannelIntakeInput {
  readonly kind?: SlackDomainEvent["kind"]
  /** Slack surface the message arrived on: a public channel or a DM. */
  readonly surface: "channel" | "im"
  /** Slack team id (`T…`), mapped to an internal Client Workspace. */
  readonly slackTeamId: string
  /** Slack channel id (`C…`/`D…`); drives client-vs-internal persona. */
  readonly slackChannelId: string
  /** Slack thread root ts that anchors the Request. */
  readonly threadTs: string
  /** ts of the triggering message. */
  readonly messageTs: string
  /** Slack user id of the author. */
  readonly userId: string
  /** Message text to feed intake. */
  readonly text: string
  /** ISO-ish timestamp for the originating message. */
  readonly timestamp: string
  /** Thread messages since the agent last replied, for intake context. */
  readonly threadMessages: readonly ThreadMessage[]
  /**
   * Fetches the full thread history from Slack, chronological. Intake prefers
   * this over `threadMessages` (which carries only the triggering message) so
   * details from earlier messages — the original mention, answers given while
   * onboarding was still running — are never dropped or re-asked. Optional and
   * best-effort: transports without it fall back to `threadMessages`.
   */
  readonly fetchThreadHistory?: () => Promise<readonly ThreadMessage[]>
  /** Posts a reply back to the originating Slack thread. */
  readonly reply: (text: string) => Promise<void>
  /**
   * Best-effort emoji acknowledgement on the triggering message — fast feedback
   * that Agency received it, posted before the slower intake reply. Optional:
   * transports without reaction support simply omit it, and it is only fired
   * for messages we actually process (never for ignored thread chatter).
   */
  readonly react?: () => Promise<void>
  /**
   * Optional hook invoked once intake has committed to replying (i.e. after the
   * drop decisions), so the transport can show the agent's native "is thinking…"
   * loading status during the LLM turn. It is never called for ignored events —
   * an untagged thread reply with no matching Request returns before this fires —
   * so unrelated human threads never get a status.
   */
  readonly beginThinking?: () => Promise<void>
}

export interface ChannelIntakeDependencies {
  readonly resolveClientWorkspace: typeof resolveClientWorkspace
  readonly getRequestByThread: typeof getRequestByThread
  readonly createRequest: (input: CreateRequestInput) => ReturnType<typeof createRequest>
  readonly getRequestById: typeof getRequestById
  readonly runIntake: (input: RunIntakeInput, channel: ChannelIntakeInput) => Promise<unknown>
  readonly routeClientFollowUp: (
    input: ClientFollowUpInput,
    channel: ChannelIntakeInput,
  ) => Promise<void>
  /** Company-level onboarding flag for the Client (true once anyone completed it). */
  readonly getOnboardingStatus: (clientId: ClientId) => Promise<boolean>
  readonly retrieveMemory: (clientId: ClientId, query: string) => Promise<readonly MemorySnippet[]>
  readonly runOnboardingConversation: (input: {
    readonly clientId: ClientId
    readonly message: string
    readonly memorySnippets: readonly MemorySnippet[]
    readonly isFirstMessage: boolean
  }) => Promise<{ readonly reply: string; readonly completed: boolean }>
  readonly markOnboardingCompleted: (clientId: ClientId) => Promise<void>
  /**
   * Serialises turns per Slack thread (see `thread-lock.ts`): two events on the
   * same thread must not run concurrently, or both read the same stale intake
   * state and both reply. Injected so unit tests can run without a database.
   */
  readonly withThreadLock: <T>(key: ThreadLockKey, turn: () => Promise<T>) => Promise<T>
}

const defaultDependencies: ChannelIntakeDependencies = {
  resolveClientWorkspace,
  getRequestByThread,
  createRequest,
  getRequestById,
  runIntake: runIntakeWithChannelTransport,
  routeClientFollowUp: routeClientFollowUpWithChannelTransport,
  getOnboardingStatus: getClientOnboardingStatus,
  retrieveMemory: async (clientId, query) => {
    const eve = createEveClient()
    return retrieveMemorySafely(eve, clientId, query)
  },
  runOnboardingConversation: async (input) => {
    const eve = createEveClient()
    return eve.invokeOnboardingConversation({ ...input, onboardingCompleted: false })
  },
  markOnboardingCompleted: markClientOnboardingCompleted,
  withThreadLock: (key, turn) => withThreadTurnLock(key, turn),
}

/**
 * Drive one intake turn for a Slack message delivered by the eve channel.
 *
 * Resolves (or creates) the Request anchored on the thread, then runs the
 * shared `runIntake` orchestrator with the channel's reply transport injected.
 */
export async function runChannelIntake(
  input: ChannelIntakeInput,
  deps: ChannelIntakeDependencies = defaultDependencies,
): Promise<void> {
  // One turn per thread at a time. Everything — including the Request/state
  // reads — happens inside the lease, so a turn always sees the state left by
  // the previous turn instead of racing it (two events on one thread used to
  // produce two interleaved replies, one of them recapping a stale draft).
  return deps.withThreadLock(
    {
      slackTeamId: input.slackTeamId,
      channelId: input.slackChannelId,
      threadId: input.threadTs,
    },
    () => runChannelIntakeTurn(input, deps),
  )
}

async function runChannelIntakeTurn(
  input: ChannelIntakeInput,
  deps: ChannelIntakeDependencies,
): Promise<void> {
  const resolved = await deps.resolveClientWorkspace(WorkspaceId(input.slackTeamId))
  const eventKind = input.kind ?? eventKindForSurface(input.surface)
  const isThreadReply = eventKind === "slack.thread.reply"

  // Mentions and DMs are always processed, so acknowledge them immediately —
  // an emoji react is the fastest signal that Agency saw the message, landing
  // well before the intake reply. Thread replies are acknowledged further down,
  // but only once they resolve to a real Request: an untagged reply in a thread
  // we never opened is ignored, and must not be acked.
  if (!isThreadReply) {
    await acknowledgeMessage(input)
  }

  // Company-level onboarding gate. While the org has not onboarded, the whole
  // conversation is onboarding, not intake — including follow-up thread replies.
  const onboardingCompleted = await deps.getOnboardingStatus(resolved.clientId)
  if (!onboardingCompleted) {
    // DMs re-enter this gate on every message, so they need no thread anchor.
    // Channel onboarding does: the first mention opens a Request on the thread
    // so later untagged replies resolve back here and continue onboarding rather
    // than being dropped as unrelated chatter (which is why a channel onboarding
    // follow-up used to get no reply at all).
    if (input.surface === "channel") {
      const anchor = await deps.getRequestByThread(
        resolved.workspaceId,
        input.slackChannelId,
        input.threadTs,
      )
      if (!anchor) {
        if (isThreadReply) {
          return
        }
        await deps.createRequest({
          workspaceId: resolved.workspaceId,
          channelId: input.slackChannelId,
          threadId: input.threadTs,
          userId: input.userId,
          text: input.text,
        })
      } else if (isThreadReply) {
        await acknowledgeMessage(input)
      }
    }

    await input.beginThinking?.()
    await runChannelOnboardingTurn(
      input,
      deps,
      resolved.clientId,
      input.surface === "channel" && !isThreadReply,
    )
    return
  }

  let request = await deps.getRequestByThread(
    resolved.workspaceId,
    input.slackChannelId,
    input.threadTs,
  )

  if (!request) {
    if (isThreadReply) {
      return
    }

    const requestId = await deps.createRequest({
      workspaceId: resolved.workspaceId,
      channelId: input.slackChannelId,
      threadId: input.threadTs,
      userId: input.userId,
      text: input.text,
    })
    request = await deps.getRequestById(requestId)
  }

  if (!request) {
    throw new Error("Failed to resolve Request for Slack channel intake")
  }

  // The untagged thread reply continues a real Request, so it is not being
  // ignored — acknowledge it now (mentions/DMs were already acked above).
  if (isThreadReply) {
    await acknowledgeMessage(input)
  }

  const event: SlackDomainEvent = {
    kind: eventKind,
    workspaceId: resolved.workspaceId,
    channelId: input.slackChannelId,
    channelType: input.surface,
    threadId: input.threadTs,
    messageId: input.messageTs,
    userId: input.userId,
    text: input.text,
    timestamp: input.timestamp,
  }

  if (request.status === "SentToClient") {
    await input.beginThinking?.()
    await deps.routeClientFollowUp({ event, request, clientId: resolved.clientId }, input)
    return
  }

  await input.beginThinking?.()

  // Thread the raw Slack team id so persona routing can detect the Propaganda
  // Workspace: the `event.workspaceId` above is the internal Client Workspace id
  // and can never equal PROPAGANDA_WORKSPACE_ID, so a review-channel mention
  // would otherwise always resolve to the client persona.
  await deps.runIntake(
    { event, request, clientId: resolved.clientId, slackTeamId: input.slackTeamId },
    input,
  )
}

function eventKindForSurface(surface: ChannelIntakeInput["surface"]): SlackDomainEvent["kind"] {
  return surface === "im" ? "slack.direct_message" : "slack.mention"
}

/**
 * Fire the channel's best-effort emoji acknowledgement, if the transport
 * provides one.
 *
 * A failed reaction (missing scope on an older install, a revoked token, a
 * message that has since been deleted) must never fail the intake turn, so any
 * error is logged and swallowed rather than propagated.
 */
async function acknowledgeMessage(input: ChannelIntakeInput): Promise<void> {
  if (!input.react) {
    return
  }
  try {
    await input.react()
  } catch (error) {
    console.warn("Slack channel intake: emoji acknowledgement failed", error)
  }
}

/**
 * Run one onboarding turn for a not-yet-onboarded Client and deliver the reply.
 *
 * Onboarding is company-level: once any user in the workspace completes it, the
 * Client's `onboardingCompleted` flag flips and intake proceeds normally. The
 * reply is delivered in place — inline in the DM, or in the channel thread where
 * the bot was @mentioned — so the conversation continues where it started.
 */
async function runChannelOnboardingTurn(
  input: ChannelIntakeInput,
  deps: ChannelIntakeDependencies,
  clientId: ClientId,
  isFirstMessage: boolean,
): Promise<void> {
  const memorySnippets = await deps.retrieveMemory(clientId, input.text)

  let result: { readonly reply: string; readonly completed: boolean }
  try {
    result = await deps.runOnboardingConversation({
      clientId,
      message: input.text,
      memorySnippets,
      isFirstMessage,
    })
  } catch (error) {
    // The onboarding subagent failed (e.g. it returned no structured output).
    // Never leave the person hanging: send a friendly fallback in place and log,
    // leaving onboarding incomplete so their next message tries again.
    console.error("Slack channel intake: onboarding conversation failed", error)
    await input.reply(
      "Sorry — I hit a snag getting set up. Could you say that again in a moment? If it keeps happening, @mention me in a channel and tell me what you need and I'll take it from there.",
    )
    return
  }

  if (result.completed) {
    await deps.markOnboardingCompleted(clientId)
  }

  await input.reply(result.reply)
}

async function runIntakeWithChannelTransport(
  input: RunIntakeInput,
  channel: ChannelIntakeInput,
): Promise<unknown> {
  const eve = createEveClient()

  const deps = createIntakeDependencies({
    sendThreadReply: async (_event, text) => {
      await channel.reply(text)
      return { ok: true as const, messageId: channel.messageTs }
    },
    buildContext: async (_event, clientId, _requestId): Promise<IntakeContext> => ({
      threadMessages: await resolveThreadMessages(channel),
      recentChannelMessages: [],
      memorySnippets: await retrieveMemorySafely(eve, clientId, channel.text),
      researchNotes: [],
    }),
  })

  return runIntake(input, deps)
}

async function routeClientFollowUpWithChannelTransport(
  input: ClientFollowUpInput,
  channel: ChannelIntakeInput,
): Promise<void> {
  await routeClientFollowUp(input, {
    sendThreadReply: async (_event, text) => {
      await channel.reply(text)
      return { ok: true as const, messageId: channel.messageTs }
    },
  })
}

/**
 * Prefer the full thread history over the transport's single triggering
 * message, degrading gracefully: a transport without `fetchThreadHistory`, a
 * Slack fetch failure, or an empty result all fall back to `threadMessages` so
 * the turn still runs on at least the message that triggered it.
 */
export async function resolveThreadMessages(
  channel: Pick<ChannelIntakeInput, "threadMessages" | "fetchThreadHistory">,
): Promise<readonly ThreadMessage[]> {
  if (!channel.fetchThreadHistory) {
    return channel.threadMessages
  }
  try {
    const history = await channel.fetchThreadHistory()
    return history.length > 0 ? history : channel.threadMessages
  } catch (error) {
    console.warn(
      "Slack channel intake: thread history fetch failed; using triggering message only",
      error,
    )
    return channel.threadMessages
  }
}

/**
 * Memory retrieval is best-effort context enrichment, so a failure (e.g. the
 * Eve memory endpoint being unreachable from the runtime) degrades to no
 * snippets rather than failing the intake turn.
 */
async function retrieveMemorySafely(
  eve: ReturnType<typeof createEveClient>,
  clientId: Parameters<ReturnType<typeof createEveClient>["invokeMemoryRetrieve"]>[0],
  query: string,
): Promise<IntakeContext["memorySnippets"]> {
  try {
    return await eve.invokeMemoryRetrieve(clientId, query, 5)
  } catch (error) {
    console.warn("Slack channel intake: memory retrieval failed", error)
    return []
  }
}
