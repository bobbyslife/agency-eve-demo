/**
 * Handler for the `/requests` slash command: shows the invoking client's open
 * Requests and where each one is in the lifecycle.
 *
 * The client is resolved from the Slack `team_id` server-side (never from the
 * command text), so a member can only ever see their own workspace's Requests.
 * Following the lifecycle/installation-store pattern, the data access is hidden
 * behind a {@link RequestsCommandDependencies} seam so the handler can be unit
 * tested with in-memory fakes — no database.
 */

import { and, desc, eq, ne } from "drizzle-orm"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { WorkspaceId } from "../shared/types"
import { WorkspaceId as makeWorkspaceId } from "../shared/types"
import {
  formatRequestStatusBlocks,
  type RequestStatusItem,
} from "../slack/request-status-formatter"
import type { SlackSlashCommand, SlashCommandResponse } from "../slack/slash-command"

/** Most-recent Requests returned for one workspace; bounds the reply size. */
const MAX_REQUESTS = 25

/**
 * Data-access seam for {@link handleRequestsCommand}. Defaults wire to Drizzle;
 * tests supply fakes.
 */
export interface RequestsCommandDependencies {
  /**
   * Resolve a Slack `team_id` to its Client Workspace id, or `null` when the
   * workspace has no Client on record. Read-only: unlike
   * `resolveClientWorkspace`, it never creates a Client for an unknown team.
   */
  readonly resolveWorkspaceId: (teamId: string) => Promise<WorkspaceId | null>
  /** List a workspace's non-terminal Requests, newest first. */
  readonly listActiveRequests: (workspaceId: WorkspaceId) => Promise<RequestStatusItem[]>
}

/** Production data access backed by the shared Drizzle client. */
export function createDrizzleRequestsCommandDependencies(db: Db): RequestsCommandDependencies {
  return {
    async resolveWorkspaceId(teamId: string): Promise<WorkspaceId | null> {
      const rows = await db
        .select({ id: schema.clientWorkspaces.id })
        .from(schema.clientWorkspaces)
        .where(eq(schema.clientWorkspaces.slackWorkspaceId, teamId))
        .limit(1)

      const row = rows[0]
      return row ? makeWorkspaceId(row.id) : null
    },

    async listActiveRequests(workspaceId: WorkspaceId): Promise<RequestStatusItem[]> {
      const rows = await db
        .select({
          id: schema.requests.id,
          status: schema.requests.status,
          channelId: schema.requests.channelId,
          updatedAt: schema.requests.updatedAt,
          goal: schema.briefs.goal,
          serviceCategory: schema.briefs.serviceCategory,
        })
        .from(schema.requests)
        .leftJoin(schema.briefs, eq(schema.briefs.requestId, schema.requests.id))
        // "Active" = everything that hasn't reached the terminal Closed state.
        .where(
          and(eq(schema.requests.workspaceId, workspaceId), ne(schema.requests.status, "Closed")),
        )
        .orderBy(desc(schema.requests.updatedAt))
        .limit(MAX_REQUESTS)

      return rows
    },
  }
}

function defaultDependencies(): RequestsCommandDependencies {
  return createDrizzleRequestsCommandDependencies(getDb())
}

/**
 * Build the ephemeral reply for a `/requests` invocation.
 *
 * Resolves the client from the command's `team_id`, lists that client's active
 * Requests, and formats them into Block Kit. A workspace with no Client on
 * record yields the same empty-state reply as a client with no open Requests,
 * so an uninstalled-but-reachable surface never leaks an error to the member.
 */
export async function handleRequestsCommand(
  command: SlackSlashCommand,
  deps: RequestsCommandDependencies = defaultDependencies(),
): Promise<SlashCommandResponse> {
  const workspaceId = await deps.resolveWorkspaceId(command.teamId)
  const items = workspaceId ? await deps.listActiveRequests(workspaceId) : []

  return {
    response_type: "ephemeral",
    text:
      items.length === 0
        ? "You don't have any active requests right now."
        : `You have ${items.length} active request${items.length === 1 ? "" : "s"}.`,
    blocks: formatRequestStatusBlocks(items),
  }
}
