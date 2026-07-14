/**
 * Install-time Onboarding Scan.
 *
 * Derives a candidate Client identity from Slack workspace metadata, runs a
 * lightweight external research pass, and stores initial Client Memory with
 * source attribution. The resulting Client is marked as needing verification
 * so a Propaganda Admin can correct the identity before quoting.
 *
 * The scan intentionally uses only workspace metadata and external research;
 * it does not dump Slack channel history.
 */

import { eq } from "drizzle-orm"
import { log } from "../audit/logger"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { ClientId, MemoryId, WorkspaceId } from "../shared/types"
import {
  ClientId as makeClientId,
  MemoryId as makeMemoryId,
  WorkspaceId as makeWorkspaceId,
} from "../shared/types"
import { researchCompany } from "./research"
import { saveMemory } from "./store"

export interface OnboardingScanInput {
  readonly slackWorkspaceId: string
  readonly slackTeamName?: string
  readonly slackDomain?: string
  readonly installedByUserId: string
}

export interface OnboardingScanResult {
  readonly clientId: ClientId
  readonly workspaceId: WorkspaceId
  readonly memoryIds: readonly MemoryId[]
}

/**
 * Run the Onboarding Scan for a newly installed Client Workspace.
 *
 * Idempotent: if the workspace already exists, the scan returns the existing
 * client/workspace and does not duplicate memory.
 */
export async function runOnboardingScan(input: OnboardingScanInput): Promise<OnboardingScanResult> {
  const db = getDb()

  const existingWorkspace = await db
    .select({ id: schema.clientWorkspaces.id, clientId: schema.clientWorkspaces.clientId })
    .from(schema.clientWorkspaces)
    .where(eq(schema.clientWorkspaces.slackWorkspaceId, input.slackWorkspaceId))
    .limit(1)

  const workspaceRow = existingWorkspace[0]
  if (workspaceRow) {
    const memoryIds = await listExistingMemoryIds(makeClientId(workspaceRow.clientId))
    return {
      clientId: makeClientId(workspaceRow.clientId),
      workspaceId: makeWorkspaceId(workspaceRow.id),
      memoryIds,
    }
  }

  const candidateName = deriveClientName(input)
  const candidateDomain = deriveClientDomain(input)

  const clientRows = await db
    .insert(schema.clients)
    .values({
      name: candidateName,
      domain: candidateDomain ?? null,
      verified: false,
      needsVerification: true,
    })
    .returning({ id: schema.clients.id })

  const client = clientRows[0]
  if (!client) {
    throw new Error("Failed to create Client during Onboarding Scan")
  }

  const workspaceRows = await db
    .insert(schema.clientWorkspaces)
    .values({
      clientId: client.id,
      slackWorkspaceId: input.slackWorkspaceId,
      slackTeamName: input.slackTeamName ?? null,
      invitedChannels: [],
    })
    .onConflictDoUpdate({
      target: schema.clientWorkspaces.slackWorkspaceId,
      set: {
        slackTeamName: input.slackTeamName ?? null,
      },
    })
    .returning({ id: schema.clientWorkspaces.id, clientId: schema.clientWorkspaces.clientId })

  const workspace = workspaceRows[0]
  if (!workspace) {
    throw new Error("Failed to create ClientWorkspace during Onboarding Scan")
  }

  const workspaceId = makeWorkspaceId(workspace.id)
  const resolvedClientId = makeClientId(workspace.clientId)

  const memoryIds: MemoryId[] = []

  memoryIds.push(
    await saveMemory({
      clientId: resolvedClientId,
      content: `Client workspace team name is "${candidateName}".`,
      source: "slack.workspace.metadata",
    }),
  )

  if (candidateDomain) {
    memoryIds.push(
      await saveMemory({
        clientId: resolvedClientId,
        content: `Company domain is ${candidateDomain}.`,
        source: "slack.workspace.metadata",
      }),
    )
  }

  const findings = await researchCompany({ companyName: candidateName, domain: candidateDomain })
  for (const finding of findings) {
    memoryIds.push(
      await saveMemory({
        clientId: resolvedClientId,
        content: finding.summary,
        source: "web.search",
        sourceUrl: finding.sourceUrl,
      }),
    )
  }

  await log(
    input.installedByUserId,
    "client.onboarding_scan_completed",
    "client",
    resolvedClientId,
    {
      workspaceId: workspaceId,
      slackWorkspaceId: input.slackWorkspaceId,
      slackTeamName: input.slackTeamName,
      memoryCount: memoryIds.length,
    },
  )

  return { clientId: resolvedClientId, workspaceId, memoryIds }
}

function deriveClientName(input: OnboardingScanInput): string {
  if (input.slackTeamName) {
    return input.slackTeamName.trim()
  }
  if (input.slackDomain) {
    const parts = input.slackDomain.split(".")
    const withoutTld = parts[0] ?? input.slackDomain
    return capitalizeFirst(withoutTld)
  }
  return `Workspace ${input.slackWorkspaceId}`
}

function deriveClientDomain(input: OnboardingScanInput): string | undefined {
  return input.slackDomain?.trim() || undefined
}

function capitalizeFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

async function listExistingMemoryIds(clientId: ClientId): Promise<readonly MemoryId[]> {
  const db = getDb()

  const rows = await db
    .select({ id: schema.clientMemory.id })
    .from(schema.clientMemory)
    .where(eq(schema.clientMemory.clientId, clientId))

  return rows.map((row) => makeMemoryId(row.id))
}
