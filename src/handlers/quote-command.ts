/**
 * Handler for the `/quote` slash command: list the active Quotes the invoker may
 * view, each with a link button that opens its public quote page.
 *
 * The command serves both audiences from one entry point, choosing the listing
 * by where and by whom it was run — mirroring the `/requests` (client) and
 * `/pipeline` (admin) gates:
 *   - Admin view — when invoked from the configured Propaganda review channel by
 *     a Propaganda admin, it lists active Quotes across every Client.
 *   - Client view — otherwise, it resolves the Client from the Slack `team_id`
 *     server-side (never from the command text) and lists only that workspace's
 *     active Quotes, so a member can only ever see their own.
 *
 * "Active" means the Quote's Request has not reached the terminal `Closed`
 * state. Each listed button is a URL link to that Quote's public page (see
 * `src/quote/page/render.ts`), so opening it is handled client-side; this
 * handler only builds the picker. Like the other command handlers, every gate
 * and query is injected so the branching is unit-testable without env, Slack, or
 * a database.
 */

import { and, desc, eq, ne } from "drizzle-orm"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { env } from "../env"
import { createCompositeAdminResolver, createDbAdminStore } from "../permissions/admin"
import type { WorkspaceId } from "../shared/types"
import { WorkspaceId as makeWorkspaceId } from "../shared/types"
import { formatQuoteListBlocks, type QuoteListItem } from "../slack/quote-formatter"
import type { SlackSlashCommand, SlashCommandResponse } from "../slack/slash-command"

/** Most-recent Quotes returned per listing; bounds the reply size. */
const MAX_QUOTES = 25

/**
 * Authorization + data-access seam for {@link handleQuoteCommand}. Defaults wire
 * to env config, the composite admin resolver, and Drizzle; tests fake them.
 */
export interface QuoteCommandDependencies {
  /** Whether the command was invoked from the configured Propaganda review channel. */
  readonly isConfiguredChannel: (teamId: string, channelId: string) => boolean
  /** Whether the invoking Slack user is a Propaganda admin. */
  readonly isAdmin: (userId: string) => Promise<boolean>
  /**
   * Resolve a Slack `team_id` to its Client Workspace id, or `null` when the
   * workspace has no Client on record. Read-only — never creates a Client.
   */
  readonly resolveWorkspaceId: (teamId: string) => Promise<WorkspaceId | null>
  /** List one workspace's active Quotes (latest per Request), newest first. */
  readonly listActiveQuotesForWorkspace: (workspaceId: WorkspaceId) => Promise<QuoteListItem[]>
  /** List active Quotes across all Clients (latest per Request), newest first. */
  readonly listAllActiveQuotes: () => Promise<QuoteListItem[]>
}

/**
 * True when the slash command came from the configured Propaganda review channel.
 * Both the workspace and channel must match; an unset env var closes the gate so
 * a misconfigured deploy fails safe. Mirrors `pipeline-command.ts`.
 */
function isPropagandaReviewChannel(teamId: string, channelId: string): boolean {
  return (
    env.PROPAGANDA_WORKSPACE_ID !== undefined &&
    teamId === env.PROPAGANDA_WORKSPACE_ID &&
    channelId === env.PROPAGANDA_REVIEW_CHANNEL_ID
  )
}

/**
 * Collapse Quote-per-Request rows (ordered newest Request first, newest Quote
 * first) to one row per Request — the latest Quote — capped at {@link MAX_QUOTES}
 * Requests. The ordering guarantees the first row seen for a Request is its
 * latest Quote.
 */
function latestQuotePerRequest(
  rows: readonly (QuoteListItem & { requestUpdatedAt: Date })[],
): QuoteListItem[] {
  const seen = new Set<string>()
  const items: QuoteListItem[] = []
  for (const row of rows) {
    if (seen.has(row.requestId)) {
      continue
    }
    seen.add(row.requestId)
    const { requestUpdatedAt: _drop, ...item } = row
    items.push(item)
    if (items.length >= MAX_QUOTES) {
      break
    }
  }
  return items
}

/** Production data access backed by the shared Drizzle client. */
export function createDrizzleQuoteCommandDependencies(db: Db): {
  listActiveQuotesForWorkspace: (workspaceId: WorkspaceId) => Promise<QuoteListItem[]>
  listAllActiveQuotes: () => Promise<QuoteListItem[]>
} {
  return {
    async listActiveQuotesForWorkspace(workspaceId: WorkspaceId): Promise<QuoteListItem[]> {
      const rows = await db
        .select({
          quoteId: schema.quotes.id,
          requestId: schema.requests.id,
          status: schema.requests.status,
          requestUpdatedAt: schema.requests.updatedAt,
          goal: schema.briefs.goal,
          serviceCategory: schema.briefs.serviceCategory,
        })
        .from(schema.quotes)
        .innerJoin(schema.requests, eq(schema.requests.id, schema.quotes.requestId))
        .leftJoin(schema.briefs, eq(schema.briefs.requestId, schema.requests.id))
        .where(
          and(eq(schema.requests.workspaceId, workspaceId), ne(schema.requests.status, "Closed")),
        )
        .orderBy(desc(schema.requests.updatedAt), desc(schema.quotes.createdAt))

      return latestQuotePerRequest(rows)
    },

    async listAllActiveQuotes(): Promise<QuoteListItem[]> {
      const rows = await db
        .select({
          quoteId: schema.quotes.id,
          requestId: schema.requests.id,
          status: schema.requests.status,
          requestUpdatedAt: schema.requests.updatedAt,
          goal: schema.briefs.goal,
          serviceCategory: schema.briefs.serviceCategory,
          clientName: schema.clients.name,
        })
        .from(schema.quotes)
        .innerJoin(schema.requests, eq(schema.requests.id, schema.quotes.requestId))
        .innerJoin(
          schema.clientWorkspaces,
          eq(schema.clientWorkspaces.id, schema.requests.workspaceId),
        )
        .innerJoin(schema.clients, eq(schema.clients.id, schema.clientWorkspaces.clientId))
        .leftJoin(schema.briefs, eq(schema.briefs.requestId, schema.requests.id))
        .where(ne(schema.requests.status, "Closed"))
        .orderBy(desc(schema.requests.updatedAt), desc(schema.quotes.createdAt))

      return latestQuotePerRequest(rows)
    },
  }
}

function defaultDependencies(): QuoteCommandDependencies {
  const db = getDb()
  const adminResolver = createCompositeAdminResolver(createDbAdminStore())
  const { listActiveQuotesForWorkspace, listAllActiveQuotes } =
    createDrizzleQuoteCommandDependencies(db)
  return {
    isConfiguredChannel: isPropagandaReviewChannel,
    isAdmin: (userId) => adminResolver.isAdmin(userId),
    async resolveWorkspaceId(teamId: string): Promise<WorkspaceId | null> {
      const rows = await db
        .select({ id: schema.clientWorkspaces.id })
        .from(schema.clientWorkspaces)
        .where(eq(schema.clientWorkspaces.slackWorkspaceId, teamId))
        .limit(1)
      const row = rows[0]
      return row ? makeWorkspaceId(row.id) : null
    },
    listActiveQuotesForWorkspace,
    listAllActiveQuotes,
  }
}

/**
 * Build the ephemeral reply for a `/quote` invocation.
 *
 * Picks the admin (cross-client) listing when the command came from the
 * Propaganda review channel and the user is an admin; otherwise the client
 * listing scoped to the invoking workspace. Both yield the same empty-state copy
 * when there is nothing to fetch, so an uninstalled-but-reachable surface or a
 * client with no quotes never leaks an error.
 */
export async function handleQuoteCommand(
  command: SlackSlashCommand,
  deps: QuoteCommandDependencies = defaultDependencies(),
): Promise<SlashCommandResponse> {
  const isAdminView =
    deps.isConfiguredChannel(command.teamId, command.channelId) &&
    (await deps.isAdmin(command.userId))

  if (isAdminView) {
    const items = await deps.listAllActiveQuotes()
    return {
      response_type: "ephemeral",
      text:
        items.length === 0
          ? "There are no active quotes to fetch right now."
          : `${items.length} active quote${items.length === 1 ? "" : "s"} you can fetch.`,
      blocks: formatQuoteListBlocks(items, true),
    }
  }

  const workspaceId = await deps.resolveWorkspaceId(command.teamId)
  const items = workspaceId ? await deps.listActiveQuotesForWorkspace(workspaceId) : []
  return {
    response_type: "ephemeral",
    text:
      items.length === 0
        ? "You don't have any active quotes right now."
        : `You have ${items.length} active quote${items.length === 1 ? "" : "s"}.`,
    blocks: formatQuoteListBlocks(items, false),
  }
}
