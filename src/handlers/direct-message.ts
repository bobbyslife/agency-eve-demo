/**
 * Direct Message handler.
 *
 * Routes Slack DM replies into the Onboarding Subagent. The conversation is
 * stateless: the subagent sees the user's message plus any existing Client
 * Memory and returns a reply for the backend to deliver.
 */

import { createEveClient } from "../agents/eve/client"
import { getClientOnboardingStatus, markClientOnboardingCompleted } from "../clients/onboarding"
import { resolveClientWorkspace } from "../handlers/mention"
import type { ClientId, MemorySnippet, SlackDomainEvent, WorkspaceId } from "../shared/types"
import { sendDirectMessage } from "../slack/messenger"

export interface DirectMessageDependencies {
  readonly resolveClientWorkspace: (
    slackWorkspaceId: WorkspaceId,
    teamName?: string,
  ) => Promise<{ readonly workspaceId: WorkspaceId; readonly clientId: ClientId }>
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
  readonly sendDirectMessage: typeof sendDirectMessage
}

const defaultDependencies: DirectMessageDependencies = {
  resolveClientWorkspace,
  getOnboardingStatus: getClientOnboardingStatus,
  retrieveMemory: async (clientId, query, limit) => {
    const eve = createEveClient()
    return eve.invokeMemoryRetrieve(clientId, query, limit)
  },
  runOnboardingConversation: async (input) => {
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
  sendDirectMessage,
}

/**
 * Handle a direct message from a user in a Client Workspace.
 *
 * Resolves the client, retrieves relevant memory, delegates to the Onboarding
 * Subagent, and delivers the reply. Marks onboarding completed when the
 * subagent signals completion.
 */
export async function handleDirectMessage(
  event: SlackDomainEvent,
  deps: DirectMessageDependencies = defaultDependencies,
): Promise<void> {
  const resolved = await deps.resolveClientWorkspace(event.workspaceId)

  const onboardingCompleted = await deps.getOnboardingStatus(resolved.clientId)

  const memorySnippets = await deps.retrieveMemory(resolved.clientId, event.text, 5)

  const result = await deps.runOnboardingConversation({
    clientId: resolved.clientId,
    message: event.text,
    memorySnippets,
    isFirstMessage: false,
    onboardingCompleted,
  })

  if (result.completed && !onboardingCompleted) {
    await deps.markOnboardingCompleted(resolved.clientId)
  }

  await deps.sendDirectMessage(event, result.reply)
}
