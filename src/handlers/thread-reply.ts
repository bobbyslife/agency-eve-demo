/**
 * Thread reply handler.
 *
 * Routes replies inside an intake thread to the Intake Agent. The handler
 * resolves the active Request and its owning Client, then hands off to
 * `runIntake` for conversational reasoning.
 */

import { type ClientFollowUpInput, routeClientFollowUp } from "../client-messenger/followup"
import { getClientOnboardingStatus, markClientOnboardingCompleted } from "../clients/onboarding"
import { runIntake } from "../intake/agent"
import { getRequestByThread } from "../lifecycle/manager"
import type { ClientId, MemorySnippet, Request, SlackDomainEvent } from "../shared/types"
import { resolveClientWorkspace } from "./mention"

const INTAKE_STATUSES: readonly Request["status"][] = [
  "Mentioned",
  "Clarifying",
  "Researching",
  "NeedsClientInfo",
]

export interface ThreadReplyDependencies {
  readonly getRequestByThread: (
    workspaceId: SlackDomainEvent["workspaceId"],
    channelId: string,
    threadId: string,
  ) => ReturnType<typeof getRequestByThread>
  readonly resolveClientWorkspace: (
    slackWorkspaceId: SlackDomainEvent["workspaceId"],
    teamName?: string,
  ) => ReturnType<typeof resolveClientWorkspace>
  readonly getOnboardingStatus: (clientId: ClientId) => Promise<boolean>
  readonly retrieveMemory: (
    clientId: ClientId,
    query: string,
    limit?: number,
  ) => Promise<readonly MemorySnippet[]>
  readonly runOnboardingConversation: (input: {
    readonly clientId: ClientId
    readonly message: string
    readonly memorySnippets: readonly MemorySnippet[]
    readonly isFirstMessage: boolean
    readonly onboardingCompleted: boolean
  }) => Promise<{
    readonly reply: string
    readonly completed: boolean
    readonly memoryRecords?: readonly { readonly content: string; readonly source?: string }[]
  }>
  readonly markOnboardingCompleted: (clientId: ClientId) => Promise<void>
  readonly sendThreadReply: (event: SlackDomainEvent, text: string) => Promise<unknown>
  readonly runIntake: (input: {
    readonly event: SlackDomainEvent
    readonly request: NonNullable<Awaited<ReturnType<typeof getRequestByThread>>>
    readonly clientId: Awaited<ReturnType<typeof resolveClientWorkspace>>["clientId"]
  }) => ReturnType<typeof runIntake>
  readonly routeClientFollowUp: (input: ClientFollowUpInput) => Promise<void>
}

const defaultDependencies: ThreadReplyDependencies = {
  getRequestByThread,
  resolveClientWorkspace,
  getOnboardingStatus: getClientOnboardingStatus,
  retrieveMemory: async (clientId, query, limit) => {
    const { createEveClient } = await import("../agents/eve/client")
    const eve = createEveClient()
    return eve.invokeMemoryRetrieve(clientId, query, limit)
  },
  runOnboardingConversation: async (input) => {
    const { createEveClient } = await import("../agents/eve/client")
    const eve = createEveClient()
    return eve.invokeOnboardingConversation({
      clientId: input.clientId,
      message: input.message,
      memorySnippets: input.memorySnippets,
      isFirstMessage: input.isFirstMessage,
      onboardingCompleted: input.onboardingCompleted,
    })
  },
  markOnboardingCompleted: markClientOnboardingCompleted,
  sendThreadReply: async (event, text) => {
    const { sendThreadReply: defaultSendThreadReply } = await import("../slack/messenger")
    return defaultSendThreadReply(event, text)
  },
  runIntake,
  routeClientFollowUp,
}

/**
 * Handle a Slack thread reply inside an active client thread.
 *
 * Resolves the Request and Client. For SentToClient threads, routes to the
 * Client Response Agent. For intake-status threads, routes to onboarding if
 * the Client has not completed it, otherwise to the Intake Agent.
 */
export async function handleThreadReply(
  event: SlackDomainEvent,
  deps: ThreadReplyDependencies = defaultDependencies,
): Promise<void> {
  const request = await deps.getRequestByThread(event.workspaceId, event.channelId, event.threadId)
  if (!request) {
    throw new Error("No Request found for this thread")
  }

  const resolved = await deps.resolveClientWorkspace(event.workspaceId)

  if (request.status === "SentToClient") {
    await deps.routeClientFollowUp({
      event,
      request,
      clientId: resolved.clientId,
    })
    return
  }

  if (INTAKE_STATUSES.includes(request.status)) {
    const onboardingCompleted = await deps.getOnboardingStatus(resolved.clientId)

    if (!onboardingCompleted) {
      const memorySnippets = await deps.retrieveMemory(resolved.clientId, event.text, 5)
      const result = await deps.runOnboardingConversation({
        clientId: resolved.clientId,
        message: event.text,
        memorySnippets,
        isFirstMessage: false,
        onboardingCompleted,
      })

      if (result.completed) {
        await deps.markOnboardingCompleted(resolved.clientId)
      }

      await deps.sendThreadReply(event, result.reply)
      return
    }

    await deps.runIntake({
      event,
      request,
      clientId: resolved.clientId,
    })
  }
}
