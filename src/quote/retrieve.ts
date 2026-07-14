/**
 * Quote corpus retrieval.
 *
 * Retrieves relevant Services and Past Quotes for a Brief using a combination
 * of vector similarity (embeddings) and structured filters (active status,
 * service/category tags).
 */

import { and, eq, sql } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { generateEmbedding } from "../memory/embeddings"
import type { Brief, ClientId, PastQuote, Service, ServiceId } from "../shared/types"
import {
  ClientId as makeClientId,
  PastQuoteId as makePastQuoteId,
  ServiceId as makeServiceId,
} from "../shared/types"

export interface RetrievedService extends Service {
  readonly relevanceScore: number
}

export interface RetrievedPastQuote extends PastQuote {
  readonly relevanceScore: number
}

export interface CorpusRetrievalResult {
  readonly services: readonly RetrievedService[]
  readonly pastQuotes: readonly RetrievedPastQuote[]
}

export interface RetrieveServicesOptions {
  readonly query: string
  readonly limit?: number
  readonly includeInactive?: boolean
}

export interface RetrievePastQuotesOptions {
  readonly query: string
  readonly serviceId?: ServiceId
  readonly clientId?: ClientId
  readonly limit?: number
}

/**
 * Build a search query string from a Brief.
 */
export function briefToQuery(brief: Brief): string {
  const parts = [
    brief.goal ?? "",
    brief.serviceCategory ?? "",
    brief.deliverables ?? "",
    brief.budgetSignal ?? "",
    ...(brief.constraints ?? []),
  ]
  return parts.filter(Boolean).join("\n")
}

/**
 * Retrieve active Services by similarity to a query.
 */
export async function retrieveServices(
  options: RetrieveServicesOptions,
): Promise<readonly RetrievedService[]> {
  const db = getDb()
  const embedding = await generateEmbedding(options.query)
  const distanceSql = sql<number>`${schema.services.embedding} <=> ${JSON.stringify(embedding)}::vector`

  const rows = await db
    .select({
      id: schema.services.id,
      name: schema.services.name,
      description: schema.services.description,
      typicalDeliverables: schema.services.typicalDeliverables,
      priceSignal: schema.services.priceSignal,
      timelineSignal: schema.services.timelineSignal,
      active: schema.services.active,
      createdAt: schema.services.createdAt,
      updatedAt: schema.services.updatedAt,
      distance: distanceSql,
    })
    .from(schema.services)
    .where(options.includeInactive ? undefined : eq(schema.services.active, true))
    .orderBy(distanceSql)
    .limit(options.limit ?? 5)

  return rows.map((row) => ({
    id: makeServiceId(row.id),
    name: row.name,
    description: row.description,
    typicalDeliverables: Array.isArray(row.typicalDeliverables)
      ? (row.typicalDeliverables as string[])
      : [],
    ...(row.priceSignal ? { priceSignal: row.priceSignal } : {}),
    ...(row.timelineSignal ? { timelineSignal: row.timelineSignal } : {}),
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    relevanceScore: 1 - row.distance,
  }))
}

/**
 * Retrieve Past Quotes by similarity to a query, optionally filtered by Service
 * or Client.
 */
export async function retrievePastQuotes(
  options: RetrievePastQuotesOptions,
): Promise<readonly RetrievedPastQuote[]> {
  const db = getDb()
  const embedding = await generateEmbedding(options.query)
  const distanceSql = sql<number>`${schema.pastQuotes.embedding} <=> ${JSON.stringify(embedding)}::vector`

  const conditions = []
  if (options.serviceId) {
    conditions.push(eq(schema.pastQuotes.serviceId, options.serviceId))
  }
  if (options.clientId) {
    conditions.push(eq(schema.pastQuotes.clientId, options.clientId))
  }

  const rows = await db
    .select({
      id: schema.pastQuotes.id,
      clientId: schema.pastQuotes.clientId,
      serviceId: schema.pastQuotes.serviceId,
      scopeSummary: schema.pastQuotes.scopeSummary,
      finalPrice: schema.pastQuotes.finalPrice,
      timeline: schema.pastQuotes.timeline,
      tags: schema.pastQuotes.tags,
      createdAt: schema.pastQuotes.createdAt,
      updatedAt: schema.pastQuotes.updatedAt,
      distance: distanceSql,
    })
    .from(schema.pastQuotes)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(distanceSql)
    .limit(options.limit ?? 5)

  return rows.map((row) => ({
    id: makePastQuoteId(row.id),
    ...(row.clientId ? { clientId: makeClientId(row.clientId) } : {}),
    ...(row.serviceId ? { serviceId: makeServiceId(row.serviceId) } : {}),
    scopeSummary: row.scopeSummary,
    finalPrice: row.finalPrice,
    timeline: row.timeline,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    relevanceScore: 1 - row.distance,
  }))
}

/**
 * Retrieve relevant corpus records for a confirmed Brief.
 *
 * Combines embedding search with structured filters. If the Brief includes a
 * `serviceCategory`, it is included in the query text to improve matches.
 */
export async function retrieveCorpus(
  brief: Brief,
  options?: { readonly serviceLimit?: number; readonly pastQuoteLimit?: number },
): Promise<CorpusRetrievalResult> {
  const query = briefToQuery(brief)

  const [services, pastQuotes] = await Promise.all([
    retrieveServices({ query, limit: options?.serviceLimit ?? 5 }),
    retrievePastQuotes({ query, limit: options?.pastQuoteLimit ?? 5 }),
  ])

  return { services, pastQuotes }
}
