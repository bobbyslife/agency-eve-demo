/**
 * Quote persistence.
 *
 * Stores internal Quotes linked to a Request. Quotes are internal-only until a
 * Propaganda Admin approves the client-facing next step in Slice E.
 */

import { eq, sql } from "drizzle-orm"
import { log } from "../audit/logger"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { NotFoundError } from "../shared/errors"
import type { Quote, QuoteId, QuoteTier, RequestId, VendorId } from "../shared/types"
import { QuoteId as makeQuoteId, VendorId as makeVendorId } from "../shared/types"

export interface SaveQuoteInput {
  readonly requestId: RequestId
  readonly vendorId: VendorId
  readonly scope: string
  readonly timeline: string
  readonly price: string
  readonly tiers?: readonly QuoteTier[]
  readonly assumptions: readonly string[]
  readonly uncertainty?: readonly string[]
}

export interface UpdateQuoteInput {
  readonly scope?: string
  readonly timeline?: string
  readonly price?: string
  readonly tiers?: readonly QuoteTier[]
  readonly assumptions?: readonly string[]
  readonly uncertainty?: readonly string[]
  readonly internalNote?: string | null
  readonly pdfUrl?: string
  readonly approvedAt?: Date
  readonly sentAt?: Date
}

/**
 * Save a new internal Quote.
 */
export async function saveQuote(input: SaveQuoteInput): Promise<QuoteId> {
  const db = getDb()

  const rows = await db
    .insert(schema.quotes)
    .values({
      requestId: input.requestId,
      vendorId: input.vendorId,
      scope: input.scope,
      timeline: input.timeline,
      price: input.price,
      tiers: [...(input.tiers ?? [])],
      assumptions: [...input.assumptions],
      uncertainty: [...(input.uncertainty ?? [])],
    })
    .returning({ id: schema.quotes.id })

  const created = rows[0]
  if (!created) {
    throw new Error("Failed to save Quote")
  }

  await log("system.quote", "quote.created", "quote", created.id, {
    requestId: input.requestId,
  })

  return makeQuoteId(created.id)
}

/**
 * Load a Quote by id.
 */
export async function getQuoteById(quoteId: QuoteId): Promise<Quote> {
  const db = getDb()

  const rows = await db.select().from(schema.quotes).where(eq(schema.quotes.id, quoteId)).limit(1)

  const row = rows[0]
  if (!row) {
    throw new NotFoundError("Quote", quoteId)
  }

  return rowToQuote(row)
}

/**
 * Load all Quotes for a Request, ordered by creation time.
 */
export async function getQuotesForRequest(requestId: RequestId): Promise<readonly Quote[]> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.quotes)
    .where(eq(schema.quotes.requestId, requestId))
    .orderBy(sql`${schema.quotes.createdAt} asc`)

  return rows.map(rowToQuote)
}

/**
 * Load the most recent Quote for a Request.
 */
export async function getLatestQuoteForRequest(requestId: RequestId): Promise<Quote | undefined> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.quotes)
    .where(eq(schema.quotes.requestId, requestId))
    .orderBy(sql`${schema.quotes.createdAt} desc`)
    .limit(1)

  const row = rows[0]
  return row ? rowToQuote(row) : undefined
}

/**
 * Update an existing Quote.
 */
export async function updateQuote(
  actor: string,
  quoteId: QuoteId,
  updates: UpdateQuoteInput,
): Promise<void> {
  const db = getDb()

  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (updates.scope !== undefined) set["scope"] = updates.scope
  if (updates.timeline !== undefined) set["timeline"] = updates.timeline
  if (updates.price !== undefined) set["price"] = updates.price
  if (updates.tiers !== undefined) set["tiers"] = [...updates.tiers]
  if (updates.assumptions !== undefined) set["assumptions"] = [...updates.assumptions]
  if (updates.uncertainty !== undefined) set["uncertainty"] = [...updates.uncertainty]
  if (updates.internalNote !== undefined) set["internalNote"] = updates.internalNote
  if (updates.pdfUrl !== undefined) set["pdfUrl"] = updates.pdfUrl
  if (updates.approvedAt !== undefined) set["approvedAt"] = updates.approvedAt
  if (updates.sentAt !== undefined) set["sentAt"] = updates.sentAt

  await db.update(schema.quotes).set(set).where(eq(schema.quotes.id, quoteId))

  await log(actor, "quote.updated", "quote", quoteId, { updates })
}

function rowToQuote(row: {
  id: string
  requestId: string
  vendorId: string
  scope: string
  timeline: string
  price: string
  tiers: unknown
  assumptions: unknown
  uncertainty: unknown
  approvedAt: Date | null
  sentAt: Date | null
  clientFacingMessage: string | null
  internalNote: string | null
  pdfUrl: string | null
  createdAt: Date
  updatedAt: Date
}): Quote {
  return {
    id: makeQuoteId(row.id),
    requestId: row.requestId as RequestId,
    vendorId: makeVendorId(row.vendorId),
    scope: row.scope,
    timeline: row.timeline,
    price: row.price,
    tiers: Array.isArray(row.tiers) ? (row.tiers as QuoteTier[]) : [],
    assumptions: Array.isArray(row.assumptions) ? (row.assumptions as string[]) : [],
    uncertainty: Array.isArray(row.uncertainty) ? (row.uncertainty as string[]) : [],
    ...(row.internalNote ? { internalNote: row.internalNote } : {}),
    ...(row.pdfUrl ? { pdfUrl: row.pdfUrl } : {}),
    ...(row.approvedAt ? { approvedAt: row.approvedAt } : {}),
    ...(row.sentAt ? { sentAt: row.sentAt } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}
