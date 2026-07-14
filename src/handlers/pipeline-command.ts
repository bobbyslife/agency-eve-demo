/**
 * Handler for the `/pipeline` slash command: the Propaganda admin (and, later,
 * vendor) view of every Client's active Requests and where each sits in the
 * lifecycle.
 *
 * This is the privileged counterpart to the client-facing `/requests` command.
 * Two gates protect it, checked in this order so the command's existence never
 * leaks outside its home:
 *   1. Channel — it only works from the configured Propaganda review channel
 *      (`PROPAGANDA_REVIEW_CHANNEL_ID` in `PROPAGANDA_WORKSPACE_ID`), mirroring
 *      the internal-persona gate in `src/intake/agent.ts`.
 *   2. Admin — the invoking Slack user must be a Propaganda admin (DB table
 *      first, env allow-list fallback), reusing `src/permissions`.
 *
 * Like the lifecycle/installation stores, the channel check, admin check, and
 * data access are injected so the handler is unit-testable without env, Slack,
 * or a database.
 */

import { desc, eq, ne } from "drizzle-orm"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { env } from "../env"
import { createCompositeAdminResolver, createDbAdminStore } from "../permissions/admin"
import { formatPipelineBlocks, type PipelineItem } from "../slack/pipeline-formatter"
import type { SlackSlashCommand, SlashCommandResponse } from "../slack/slash-command"

/** Most-recent pipeline Requests returned; bounds the reply size. */
const MAX_REQUESTS = 25

/**
 * Authorization + data-access seam for {@link handlePipelineCommand}. Defaults
 * wire to env config, the composite admin resolver, and Drizzle; tests fake them.
 */
export interface PipelineCommandDependencies {
  /**
   * Whether the command was invoked from a configured review channel. Today this
   * is the single Propaganda review channel; it widens to per-vendor channels
   * when vendor self-service lands.
   */
  readonly isConfiguredChannel: (teamId: string, channelId: string) => boolean
  /** Whether the invoking Slack user is authorized (a Propaganda admin for now). */
  readonly isAdmin: (userId: string) => Promise<boolean>
  /** List active Requests across all Clients, newest first. */
  readonly listPipelineRequests: () => Promise<PipelineItem[]>
}

/**
 * True when the slash command came from the configured Propaganda review channel.
 *
 * Both the workspace and the channel must match: a channel id collision across
 * workspaces is implausible, but gating on the team id too keeps the rule exact
 * and mirrors `resolveIntakeMode`. When either env var is unset the gate is
 * closed (no channel qualifies), so a misconfigured deploy fails safe.
 */
function isPropagandaReviewChannel(teamId: string, channelId: string): boolean {
  return (
    env.PROPAGANDA_WORKSPACE_ID !== undefined &&
    teamId === env.PROPAGANDA_WORKSPACE_ID &&
    channelId === env.PROPAGANDA_REVIEW_CHANNEL_ID
  )
}

/** Production data access backed by the shared Drizzle client. */
export function createDrizzlePipelineCommandDependencies(db: Db): {
  listPipelineRequests: () => Promise<PipelineItem[]>
} {
  return {
    async listPipelineRequests(): Promise<PipelineItem[]> {
      const rows = await db
        .select({
          id: schema.requests.id,
          status: schema.requests.status,
          channelId: schema.requests.channelId,
          updatedAt: schema.requests.updatedAt,
          clientName: schema.clients.name,
          goal: schema.briefs.goal,
          serviceCategory: schema.briefs.serviceCategory,
        })
        .from(schema.requests)
        .innerJoin(
          schema.clientWorkspaces,
          eq(schema.clientWorkspaces.id, schema.requests.workspaceId),
        )
        .innerJoin(schema.clients, eq(schema.clients.id, schema.clientWorkspaces.clientId))
        .leftJoin(schema.briefs, eq(schema.briefs.requestId, schema.requests.id))
        // "Active" = everything that hasn't reached the terminal Closed state.
        .where(ne(schema.requests.status, "Closed"))
        .orderBy(desc(schema.requests.updatedAt))
        .limit(MAX_REQUESTS)

      return rows
    },
  }
}

function defaultDependencies(): PipelineCommandDependencies {
  const adminResolver = createCompositeAdminResolver(createDbAdminStore())
  const { listPipelineRequests } = createDrizzlePipelineCommandDependencies(getDb())
  return {
    isConfiguredChannel: isPropagandaReviewChannel,
    isAdmin: (userId) => adminResolver.isAdmin(userId),
    listPipelineRequests,
  }
}

/** A short ephemeral reply with no blocks, used for the authorization denials. */
function notice(text: string): SlashCommandResponse {
  return { response_type: "ephemeral", text, blocks: [] }
}

/**
 * Build the ephemeral reply for a `/pipeline` invocation.
 *
 * Enforces the channel gate, then the admin gate, then lists active Requests
 * across all Clients. The denial messages are deliberately ephemeral so a
 * non-admin (or a member in the wrong channel) only ever sees a private notice.
 */
export async function handlePipelineCommand(
  command: SlackSlashCommand,
  deps: PipelineCommandDependencies = defaultDependencies(),
): Promise<SlashCommandResponse> {
  if (!deps.isConfiguredChannel(command.teamId, command.channelId)) {
    return notice("`/pipeline` can only be used from the Propaganda review channel.")
  }

  if (!(await deps.isAdmin(command.userId))) {
    return notice("`/pipeline` is restricted to Propaganda admins.")
  }

  const items = await deps.listPipelineRequests()

  return {
    response_type: "ephemeral",
    text:
      items.length === 0
        ? "There are no active requests in the pipeline right now."
        : `${items.length} active request${items.length === 1 ? "" : "s"} in the pipeline.`,
    blocks: formatPipelineBlocks(items),
  }
}
