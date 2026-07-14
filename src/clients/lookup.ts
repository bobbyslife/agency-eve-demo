/**
 * Client display-name lookup.
 *
 * Resolves a human-readable Client name from a `RequestId` by walking the
 * Request → Client Workspace → Client chain. Used where a Request needs to be
 * shown to a person (e.g. the Slack approve modal) instead of an opaque id.
 */

import { and, asc, eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { RequestId } from "../shared/types"
import { getTeamName, getUserDisplayName } from "../slack/messenger"

/**
 * True when a stored Client name is really a fallback placeholder rather than a
 * real company name — empty, or the `Workspace T…` form `deriveClientName` emits
 * when Slack returned no team name at onboarding, or the raw team id itself. In
 * those cases we prefer a live `team.info` lookup.
 */
export function isPlaceholderClientName(
  name: string | null | undefined,
  teamId: string | null | undefined,
): boolean {
  const trimmed = name?.trim()
  if (!trimmed) {
    return true
  }
  if (trimmed.startsWith("Workspace ")) {
    return true
  }
  return teamId !== null && teamId !== undefined && trimmed === teamId
}

/** Injectable Slack lookup so the client-name resolver stays unit-testable. */
export interface ClientNameResolverDeps {
  readonly getTeamName: (teamId: string) => Promise<string | undefined>
}

const defaultClientNameDeps: ClientNameResolverDeps = { getTeamName }

/**
 * Return a human-readable name for the Client that owns a Request, or
 * `undefined` when the Request (or its workspace/client) cannot be found.
 *
 * Prefers the Client's stored `name`, but when that is only a `Workspace T…`
 * placeholder (Slack gave no team name at onboarding) it resolves the workspace
 * name live via `team.info` so the admin review shows the company rather than a
 * raw id. Falls back to the stored team name, then the placeholder. Callers
 * supply their own placeholder when this returns `undefined`.
 */
export async function findClientNameByRequestId(
  requestId: RequestId,
  deps: ClientNameResolverDeps = defaultClientNameDeps,
): Promise<string | undefined> {
  const db = getDb()

  const rows = await db
    .select({
      clientName: schema.clients.name,
      slackTeamName: schema.clientWorkspaces.slackTeamName,
      teamId: schema.clientWorkspaces.slackWorkspaceId,
    })
    .from(schema.requests)
    .innerJoin(schema.clientWorkspaces, eq(schema.requests.workspaceId, schema.clientWorkspaces.id))
    .innerJoin(schema.clients, eq(schema.clientWorkspaces.clientId, schema.clients.id))
    .where(eq(schema.requests.id, requestId))
    .limit(1)

  const row = rows[0]
  if (!row) {
    return undefined
  }

  if (!isPlaceholderClientName(row.clientName, row.teamId)) {
    return row.clientName ?? undefined
  }

  if (row.teamId) {
    const liveName = await deps.getTeamName(row.teamId)
    if (liveName) {
      return liveName
    }
  }

  if (!isPlaceholderClientName(row.slackTeamName, row.teamId)) {
    return row.slackTeamName ?? undefined
  }

  return row.clientName ?? row.slackTeamName ?? undefined
}

/** Injectable Slack lookup so the requester resolver stays unit-testable. */
export interface RequesterResolverDeps {
  readonly getUserDisplayName: (teamId: string, userId: string) => Promise<string | undefined>
}

const defaultRequesterDeps: RequesterResolverDeps = { getUserDisplayName }

/**
 * Return a human-readable name for the person who opened a Request — the Slack
 * user who first mentioned Agency, recorded as the actor of the `request.created`
 * audit entry. Resolves their display name through their own Client Workspace's
 * Slack install (the review lives in the Propaganda Workspace, where a raw
 * `<@id>` mention would not expand).
 *
 * Falls back to the raw Slack user id when the name cannot be resolved, and to
 * `undefined` when the Request has no recorded creator.
 */
export async function findRequesterByRequestId(
  requestId: RequestId,
  deps: RequesterResolverDeps = defaultRequesterDeps,
): Promise<string | undefined> {
  const db = getDb()

  const requesterRows = await db
    .select({ actor: schema.requestActivity.actor })
    .from(schema.requestActivity)
    .where(
      and(
        eq(schema.requestActivity.requestId, requestId),
        eq(schema.requestActivity.action, "request.created"),
      ),
    )
    .orderBy(asc(schema.requestActivity.createdAt))
    .limit(1)

  const userId = requesterRows[0]?.actor
  if (!userId) {
    return undefined
  }

  const teamRows = await db
    .select({ teamId: schema.clientWorkspaces.slackWorkspaceId })
    .from(schema.requests)
    .innerJoin(schema.clientWorkspaces, eq(schema.requests.workspaceId, schema.clientWorkspaces.id))
    .where(eq(schema.requests.id, requestId))
    .limit(1)

  const teamId = teamRows[0]?.teamId
  if (!teamId) {
    return userId
  }

  const name = await deps.getUserDisplayName(teamId, userId)
  return name ?? userId
}
