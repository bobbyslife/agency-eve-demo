import { eq } from "drizzle-orm"
import { getClientOnboardingStatus, markClientOnboardingCompleted } from "../clients/onboarding"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { type RunIntakeInput, runIntake } from "../intake/agent"
import { type CreateRequestInput, createRequest } from "../lifecycle/manager"
import type {
  ClientId,
  MemorySnippet,
  RequestId,
  SlackDomainEvent,
  WorkspaceId,
} from "../shared/types"
import { ClientId as makeClientId, WorkspaceId as makeWorkspaceId } from "../shared/types"
import { sendThreadReply } from "../slack/messenger"

export interface ResolvedWorkspace {
  readonly workspaceId: WorkspaceId
  readonly clientId: ClientId
}

export interface MentionDependencies {
  readonly resolveClientWorkspace: (
    slackWorkspaceId: WorkspaceId,
    teamName?: string,
  ) => Promise<ResolvedWorkspace>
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
  readonly sendThreadReply: (
    event: SlackDomainEvent,
    text: string,
  ) => Promise<{ readonly ok: true; readonly messageId: string }>
  readonly createRequest: (input: CreateRequestInput) => Promise<RequestId>
  readonly runIntake: (input: RunIntakeInput) => Promise<unknown>
}

const defaultDependencies: MentionDependencies = {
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
  sendThreadReply,
  createRequest,
  runIntake,
}

/**
 * Look up or create the ClientWorkspace and its owning Client for a Slack
 * workspace id. New Clients are marked as needing verification.
 */
export async function resolveClientWorkspace(
  slackWorkspaceId: WorkspaceId,
  teamName?: string,
): Promise<ResolvedWorkspace> {
  const db = getDb()

  const existing = await db
    .select({ id: schema.clientWorkspaces.id, clientId: schema.clientWorkspaces.clientId })
    .from(schema.clientWorkspaces)
    .where(eq(schema.clientWorkspaces.slackWorkspaceId, slackWorkspaceId))
    .limit(1)

  const row = existing[0]
  if (row) {
    return {
      workspaceId: makeWorkspaceId(row.id),
      clientId: makeClientId(row.clientId),
    }
  }

  const clientRows = await db
    .insert(schema.clients)
    .values({
      name: teamName || `Workspace ${slackWorkspaceId}`,
      verified: false,
      needsVerification: true,
      onboardingCompleted: false,
    })
    .returning({ id: schema.clients.id })

  const createdClient = clientRows[0]
  if (!createdClient) {
    throw new Error("Failed to create Client")
  }

  const workspaceRows = await db
    .insert(schema.clientWorkspaces)
    .values({
      clientId: createdClient.id,
      slackWorkspaceId,
      slackTeamName: teamName ?? null,
      invitedChannels: [],
    })
    .onConflictDoUpdate({
      target: schema.clientWorkspaces.slackWorkspaceId,
      set: {
        slackTeamName: teamName ?? null,
      },
    })
    .returning({ id: schema.clientWorkspaces.id, clientId: schema.clientWorkspaces.clientId })

  const createdWorkspace = workspaceRows[0]
  if (!createdWorkspace) {
    throw new Error("Failed to create ClientWorkspace")
  }

  return {
    workspaceId: makeWorkspaceId(createdWorkspace.id),
    clientId: makeClientId(createdWorkspace.clientId),
  }
}

/**
 * Handle an app-mention Slack event.
 *
 * Resolves the ClientWorkspace. If the Client has not completed onboarding,
 * runs the onboarding conversation in the thread instead of creating a Request.
 * Otherwise, creates a Request in the Mentioned state and hands off to intake.
 */
export async function handleMention(
  event: SlackDomainEvent,
  deps: MentionDependencies = defaultDependencies,
): Promise<void> {
  const resolved = await deps.resolveClientWorkspace(event.workspaceId)
  const onboardingCompleted = await deps.getOnboardingStatus(resolved.clientId)

  if (!onboardingCompleted) {
    const memorySnippets = await deps.retrieveMemory(resolved.clientId, event.text, 5)
    const result = await deps.runOnboardingConversation({
      clientId: resolved.clientId,
      message: event.text,
      memorySnippets,
      isFirstMessage: true,
      onboardingCompleted,
    })

    if (result.completed) {
      await deps.markOnboardingCompleted(resolved.clientId)
    }

    await deps.sendThreadReply(event, result.reply)
    return
  }

  const requestId = await deps.createRequest({
    workspaceId: resolved.workspaceId,
    channelId: event.channelId,
    threadId: event.threadId,
    userId: event.userId,
    text: event.text,
  })

  const request = {
    id: requestId,
    workspaceId: resolved.workspaceId,
    channelId: event.channelId,
    threadId: event.threadId,
    status: "Mentioned" as const,
    context: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  await deps.runIntake({
    event,
    request,
    clientId: resolved.clientId,
  })
}
