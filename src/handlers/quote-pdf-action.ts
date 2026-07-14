/**
 * Deliver a Quote PDF in response to a `/quote` "Get the PDF" button click.
 *
 * The picker posted by {@link handleQuoteCommand} carries each Quote's id on its
 * button; clicking it lands here (routed by the interactivity planner). This
 * loads the Quote, (re)generates its PDF if the stored one is missing or no
 * longer resolves (see {@link ensureQuotePdfBuffer}), and uploads it into the
 * channel the click came from, using that workspace's own bot token.
 *
 * Access is bound server-side, never trusted from the click: a button `value` is
 * just a Quote id, so before delivering we re-check that the clicking workspace
 * actually owns the Quote — or is the Propaganda Workspace, whose admins may
 * fetch any Client's Quote from the review channel. A mismatch refuses silently
 * (logged), so a forged or stale id can never exfiltrate another Client's PDF.
 */

import { eq } from "drizzle-orm"
import { log } from "../audit/logger"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { env } from "../env"
import { ensureQuotePdfBuffer } from "../quote/pdf/ensure"
import { getQuoteById } from "../quote/store"
import { NotFoundError } from "../shared/errors"
import type { Quote, QuoteId } from "../shared/types"
import { WorkspaceId } from "../shared/types"
import { uploadFileToThread } from "../slack/file-upload"
import { getSlackTokenForWorkspace } from "../slack/messenger"

export interface DeliverQuotePdfInput {
  readonly quoteId: QuoteId
  /** Channel the button was clicked in — where the PDF is posted. */
  readonly channelId: string
  /** Slack `team_id` of the clicking workspace — scopes access and the bot token. */
  readonly teamId: string
}

export interface DeliverQuotePdfDeps {
  readonly getQuoteById: (quoteId: QuoteId) => Promise<Quote>
  /**
   * Slack `team_id` of the workspace that owns this Quote (via its Request's
   * Client Workspace), or `null` when it can't be resolved.
   */
  readonly resolveOwningTeamId: (quoteId: QuoteId) => Promise<string | null>
  readonly ensureQuotePdfBuffer: (quote: Quote) => Promise<Buffer>
  /**
   * Whether a Slack `team_id` is the Propaganda Workspace, whose admins may fetch
   * any Client's Quote from the review channel (review-channel visibility is the
   * admin gate). Defaults to the `PROPAGANDA_WORKSPACE_ID` env check.
   */
  readonly isAdminWorkspace: (teamId: string) => boolean
  readonly getSlackTokenForWorkspace: (workspaceId: WorkspaceId) => Promise<string | null>
  readonly uploadFileToThread: (input: {
    readonly channelId: string
    readonly filename: string
    readonly contentType: string
    readonly buffer: Buffer
    readonly initialComment?: string
    readonly token?: string
  }) => Promise<unknown>
  readonly logActivity: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
}

/** Resolve the Slack team id that owns a Quote, via Request → Client Workspace. */
async function defaultResolveOwningTeamId(quoteId: QuoteId): Promise<string | null> {
  const db = getDb()
  const rows = await db
    .select({ slackWorkspaceId: schema.clientWorkspaces.slackWorkspaceId })
    .from(schema.quotes)
    .innerJoin(schema.requests, eq(schema.requests.id, schema.quotes.requestId))
    .innerJoin(schema.clientWorkspaces, eq(schema.clientWorkspaces.id, schema.requests.workspaceId))
    .where(eq(schema.quotes.id, quoteId))
    .limit(1)

  return rows[0]?.slackWorkspaceId ?? null
}

const defaultDeps: DeliverQuotePdfDeps = {
  getQuoteById,
  resolveOwningTeamId: defaultResolveOwningTeamId,
  ensureQuotePdfBuffer,
  isAdminWorkspace: (teamId) =>
    env.PROPAGANDA_WORKSPACE_ID !== undefined && teamId === env.PROPAGANDA_WORKSPACE_ID,
  getSlackTokenForWorkspace,
  uploadFileToThread,
  logActivity: log,
}

const ACTOR = "system:quote-pdf"

/**
 * True when a workspace may fetch a Quote: it owns the Quote, or it is the
 * Propaganda Workspace (whose admins fetch any Client's Quote from the review
 * channel; review-channel visibility is itself the admin gate, as in review
 * actions).
 */
function canFetch(
  clickingTeamId: string,
  owningTeamId: string | null,
  isAdminWorkspace: (teamId: string) => boolean,
): boolean {
  if (isAdminWorkspace(clickingTeamId)) {
    return true
  }
  return owningTeamId !== null && clickingTeamId === owningTeamId
}

/**
 * Resolve, ensure, and post a Quote's PDF into the clicking channel.
 *
 * Refuses (logs and returns) when the clicking workspace is not allowed to fetch
 * the Quote. Throws {@link NotFoundError} when the Quote does not exist; PDF
 * generation/upload errors also propagate so the route can log the failure.
 */
export async function deliverQuotePdf(
  input: DeliverQuotePdfInput,
  deps: DeliverQuotePdfDeps = defaultDeps,
): Promise<void> {
  const owningTeamId = await deps.resolveOwningTeamId(input.quoteId)
  if (!canFetch(input.teamId, owningTeamId, deps.isAdminWorkspace)) {
    await deps.logActivity(ACTOR, "quote.pdf-fetch-denied", "quote", input.quoteId, {
      clickingTeamId: input.teamId,
      owningTeamId,
    })
    return
  }

  const quote = await deps.getQuoteById(input.quoteId)
  if (!quote) {
    throw new NotFoundError("Quote", input.quoteId)
  }

  const buffer = await deps.ensureQuotePdfBuffer(quote)

  // Post with the clicking workspace's own install token so the upload lands in
  // its channel (the env token belongs to a single/legacy install). A null token
  // is omitted so the downstream env-token fallback applies.
  const token = (await deps.getSlackTokenForWorkspace(WorkspaceId(input.teamId))) ?? undefined

  await deps.uploadFileToThread({
    channelId: input.channelId,
    filename: `quote-${quote.id}.pdf`,
    contentType: "application/pdf",
    buffer,
    initialComment: "Here's the quote PDF.",
    ...(token ? { token } : {}),
  })

  await deps.logActivity(ACTOR, "quote.pdf-delivered", "quote", quote.id, {
    channelId: input.channelId,
    teamId: input.teamId,
  })
}
