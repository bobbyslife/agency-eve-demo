/**
 * Corpus Manager.
 *
 * Owns the admin-curated quote corpus: Services and Past Quotes. Only records
 * created or approved by a Propaganda Admin are visible to the Quote Agent.
 * Agents may submit suggestions, but suggestions sit in a separate queue until
 * an admin approves them.
 */

import { and, eq, sql } from "drizzle-orm"
import { log } from "../audit/logger"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { generateEmbedding } from "../memory/embeddings"
import { NotFoundError, UnauthorizedActionError } from "../shared/errors"
import type { ClientId, PastQuote, PastQuoteId, Service, ServiceId } from "../shared/types"
import {
  ClientId as makeClientId,
  PastQuoteId as makePastQuoteId,
  ServiceId as makeServiceId,
} from "../shared/types"

export interface CreateServiceInput {
  readonly name: string
  readonly description: string
  readonly typicalDeliverables?: readonly string[]
  readonly priceSignal?: string
  readonly timelineSignal?: string
  readonly active?: boolean
}

export interface UpdateServiceInput {
  readonly name?: string
  readonly description?: string
  readonly typicalDeliverables?: readonly string[]
  readonly priceSignal?: string
  readonly timelineSignal?: string
  readonly active?: boolean
}

export interface ImportPastQuoteInput {
  readonly clientId?: ClientId
  readonly serviceId?: ServiceId
  readonly scopeSummary: string
  readonly finalPrice: string
  readonly timeline: string
  readonly tags?: readonly string[]
}

export interface UpdatePastQuoteInput {
  readonly clientId?: ClientId | null
  readonly serviceId?: ServiceId | null
  readonly scopeSummary?: string
  readonly finalPrice?: string
  readonly timeline?: string
  readonly tags?: readonly string[]
}

export interface CorpusSuggestionInput {
  readonly type: "service" | "past_quote"
  readonly payload: Record<string, unknown>
  readonly suggestedBy: string
  readonly reason?: string
}

export interface ServiceEmbeddingFields {
  readonly name?: string
  readonly description?: string
  readonly typicalDeliverables?: readonly string[]
}

export interface PastQuoteEmbeddingFields {
  readonly scopeSummary?: string
  readonly timeline?: string
  readonly tags?: readonly string[]
}

/**
 * Text embedded for a Service row. Exported so the re-embed backfill
 * (`scripts/reembed.ts`) reproduces the exact same input the writers use.
 */
export function serviceEmbeddingText(input: ServiceEmbeddingFields): string {
  const parts = [
    input.name ?? "",
    input.description ?? "",
    input.typicalDeliverables ? input.typicalDeliverables.join(" ") : "",
  ]
  return parts.filter(Boolean).join("\n")
}

/**
 * Text embedded for a Past Quote row. Exported for the re-embed backfill so it
 * reproduces the exact same input the writers use.
 */
export function pastQuoteEmbeddingText(input: PastQuoteEmbeddingFields): string {
  const parts = [
    input.scopeSummary ?? "",
    input.timeline ?? "",
    input.tags ? input.tags.join(" ") : "",
  ]
  return parts.filter(Boolean).join("\n")
}

/**
 * Create a new Service in the quote corpus.
 *
 * Generates an embedding from the service name, description, and deliverables
 * so the Quote Agent can retrieve it by similarity.
 */
export async function createService(actor: string, input: CreateServiceInput): Promise<ServiceId> {
  if (!actor) {
    throw new UnauthorizedActionError("unknown", "corpus.service.create")
  }

  const db = getDb()
  const embedding = await generateEmbedding(serviceEmbeddingText(input))

  const rows = await db
    .insert(schema.services)
    .values({
      name: input.name,
      description: input.description,
      typicalDeliverables: [...(input.typicalDeliverables ?? [])],
      priceSignal: input.priceSignal ?? null,
      timelineSignal: input.timelineSignal ?? null,
      active: input.active ?? true,
      embedding: [...embedding],
    })
    .returning({ id: schema.services.id })

  const created = rows[0]
  if (!created) {
    throw new Error("Failed to create Service")
  }

  await log(actor, "corpus.service.created", "service", created.id, {
    name: input.name,
  })

  return makeServiceId(created.id)
}

/**
 * Update an existing Service.
 *
 * Regenerates the embedding when the content changes.
 */
export async function updateService(
  actor: string,
  serviceId: ServiceId,
  updates: UpdateServiceInput,
): Promise<void> {
  if (!actor) {
    throw new UnauthorizedActionError("unknown", "corpus.service.update")
  }

  const db = getDb()
  const existing = await getServiceById(serviceId)

  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (updates.name !== undefined) set["name"] = updates.name
  if (updates.description !== undefined) set["description"] = updates.description
  if (updates.typicalDeliverables !== undefined) {
    set["typicalDeliverables"] = [...updates.typicalDeliverables]
  }
  if (updates.priceSignal !== undefined) set["priceSignal"] = updates.priceSignal
  if (updates.timelineSignal !== undefined) set["timelineSignal"] = updates.timelineSignal
  if (updates.active !== undefined) set["active"] = updates.active

  const contentChanged =
    updates.name !== undefined ||
    updates.description !== undefined ||
    updates.typicalDeliverables !== undefined
  if (contentChanged) {
    const embedding = await generateEmbedding(serviceEmbeddingText(updates))
    set["embedding"] = [...embedding]
  }

  await db.update(schema.services).set(set).where(eq(schema.services.id, serviceId))

  await log(actor, "corpus.service.updated", "service", serviceId, {
    previousName: existing.name,
    updates,
  })
}

/**
 * Deactivate a Service so it is no longer retrieved by the Quote Agent.
 */
export async function deactivateService(actor: string, serviceId: ServiceId): Promise<void> {
  return updateService(actor, serviceId, { active: false })
}

/**
 * Load a Service by id.
 */
export async function getServiceById(serviceId: ServiceId): Promise<Service> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.services)
    .where(eq(schema.services.id, serviceId))
    .limit(1)

  const row = rows[0]
  if (!row) {
    throw new NotFoundError("Service", serviceId)
  }

  return rowToService(row)
}

/**
 * List active Services, optionally including inactive ones.
 */
export async function listServices(options?: {
  readonly includeInactive?: boolean
}): Promise<readonly Service[]> {
  const db = getDb()

  const query = db
    .select()
    .from(schema.services)
    .where(options?.includeInactive ? undefined : eq(schema.services.active, true))
    .orderBy(sql`${schema.services.createdAt} desc`)
    .limit(1000)

  const rows = await query
  return rows.map(rowToService)
}

function rowToService(row: {
  id: string
  name: string
  description: string
  typicalDeliverables: unknown
  priceSignal: string | null
  timelineSignal: string | null
  active: boolean
  createdAt: Date
  updatedAt: Date
}): Service {
  return {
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
  }
}

/**
 * Import an approved Quote as a Past Quote.
 *
 * Generates an embedding from the scope summary, timeline, and tags.
 */
export async function importPastQuote(
  actor: string,
  input: ImportPastQuoteInput,
): Promise<PastQuoteId> {
  if (!actor) {
    throw new UnauthorizedActionError("unknown", "corpus.past_quote.import")
  }

  const db = getDb()
  const embedding = await generateEmbedding(pastQuoteEmbeddingText(input))

  const rows = await db
    .insert(schema.pastQuotes)
    .values({
      clientId: input.clientId ?? null,
      serviceId: input.serviceId ?? null,
      scopeSummary: input.scopeSummary,
      finalPrice: input.finalPrice,
      timeline: input.timeline,
      tags: [...(input.tags ?? [])],
      embedding: [...embedding],
    })
    .returning({ id: schema.pastQuotes.id })

  const created = rows[0]
  if (!created) {
    throw new Error("Failed to import Past Quote")
  }

  await log(actor, "corpus.past_quote.imported", "past_quote", created.id, {
    scopeSummary: input.scopeSummary,
  })

  return makePastQuoteId(created.id)
}

/**
 * Update a Past Quote.
 */
export async function updatePastQuote(
  actor: string,
  pastQuoteId: PastQuoteId,
  updates: UpdatePastQuoteInput,
): Promise<void> {
  if (!actor) {
    throw new UnauthorizedActionError("unknown", "corpus.past_quote.update")
  }

  const db = getDb()
  const existing = await getPastQuoteById(pastQuoteId)

  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (updates.clientId !== undefined) set["clientId"] = updates.clientId ?? null
  if (updates.serviceId !== undefined) set["serviceId"] = updates.serviceId ?? null
  if (updates.scopeSummary !== undefined) set["scopeSummary"] = updates.scopeSummary
  if (updates.finalPrice !== undefined) set["finalPrice"] = updates.finalPrice
  if (updates.timeline !== undefined) set["timeline"] = updates.timeline
  if (updates.tags !== undefined) set["tags"] = [...updates.tags]

  const contentChanged =
    updates.scopeSummary !== undefined ||
    updates.timeline !== undefined ||
    updates.tags !== undefined
  if (contentChanged) {
    const embedding = await generateEmbedding(pastQuoteEmbeddingText(updates))
    set["embedding"] = [...embedding]
  }

  await db.update(schema.pastQuotes).set(set).where(eq(schema.pastQuotes.id, pastQuoteId))

  await log(actor, "corpus.past_quote.updated", "past_quote", pastQuoteId, {
    previousScopeSummary: existing.scopeSummary,
    updates,
  })
}

/**
 * Load a Past Quote by id.
 */
export async function getPastQuoteById(pastQuoteId: PastQuoteId): Promise<PastQuote> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.pastQuotes)
    .where(eq(schema.pastQuotes.id, pastQuoteId))
    .limit(1)

  const row = rows[0]
  if (!row) {
    throw new NotFoundError("Past Quote", pastQuoteId)
  }

  return rowToPastQuote(row)
}

/**
 * List Past Quotes, optionally filtered by Service or Client.
 */
export async function listPastQuotes(options?: {
  readonly serviceId?: ServiceId
  readonly clientId?: ClientId
  readonly limit?: number
}): Promise<readonly PastQuote[]> {
  const db = getDb()

  const conditions = []
  if (options?.serviceId) {
    conditions.push(eq(schema.pastQuotes.serviceId, options.serviceId))
  }
  if (options?.clientId) {
    conditions.push(eq(schema.pastQuotes.clientId, options.clientId))
  }

  const rows = await db
    .select()
    .from(schema.pastQuotes)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(sql`${schema.pastQuotes.createdAt} desc`)
    .limit(options?.limit ?? 1000)

  return rows.map(rowToPastQuote)
}

function rowToPastQuote(row: {
  id: string
  clientId: string | null
  serviceId: string | null
  scopeSummary: string
  finalPrice: string
  timeline: string
  tags: unknown
  createdAt: Date
  updatedAt: Date
}): PastQuote {
  return {
    id: makePastQuoteId(row.id),
    ...(row.clientId ? { clientId: makeClientId(row.clientId) } : {}),
    ...(row.serviceId ? { serviceId: makeServiceId(row.serviceId) } : {}),
    scopeSummary: row.scopeSummary,
    finalPrice: row.finalPrice,
    timeline: row.timeline,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * Submit a corpus suggestion from an agent.
 *
 * Suggestions do not enter the curated corpus until a Propaganda Admin
 * approves them.
 */
export async function submitCorpusSuggestion(input: CorpusSuggestionInput): Promise<string> {
  const db = getDb()

  const rows = await db
    .insert(schema.corpusSuggestions)
    .values({
      type: input.type,
      payload: input.payload,
      suggestedBy: input.suggestedBy,
      reason: input.reason ?? null,
      status: "pending",
    })
    .returning({ id: schema.corpusSuggestions.id })

  const created = rows[0]
  if (!created) {
    throw new Error("Failed to submit corpus suggestion")
  }

  return created.id
}

/**
 * List pending corpus suggestions.
 */
export async function listPendingSuggestions(): Promise<
  readonly {
    readonly id: string
    readonly type: "service" | "past_quote"
    readonly payload: Record<string, unknown>
    readonly suggestedBy: string
    readonly reason?: string
    readonly status: string
    readonly createdAt: Date
  }[]
> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.corpusSuggestions)
    .where(eq(schema.corpusSuggestions.status, "pending"))
    .orderBy(sql`${schema.corpusSuggestions.createdAt} desc`)
    .limit(1000)

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    payload: row.payload as Record<string, unknown>,
    suggestedBy: row.suggestedBy,
    ...(row.reason ? { reason: row.reason } : {}),
    status: row.status,
    createdAt: row.createdAt,
  }))
}

/**
 * Approve or reject a corpus suggestion.
 */
export async function reviewCorpusSuggestion(
  actor: string,
  suggestionId: string,
  decision: "approved" | "rejected",
): Promise<void> {
  if (!actor) {
    throw new UnauthorizedActionError("unknown", "corpus.suggestion.review")
  }

  const db = getDb()

  const rows = await db
    .select()
    .from(schema.corpusSuggestions)
    .where(eq(schema.corpusSuggestions.id, suggestionId))
    .limit(1)

  const suggestion = rows[0]
  if (!suggestion) {
    throw new NotFoundError("Corpus Suggestion", suggestionId)
  }

  await db
    .update(schema.corpusSuggestions)
    .set({ status: decision, updatedAt: new Date() })
    .where(eq(schema.corpusSuggestions.id, suggestionId))

  await log(actor, "corpus.suggestion.reviewed", "corpus_suggestion", suggestionId, {
    decision,
    type: suggestion.type,
  })
}

/**
 * Seed the corpus with one sample Service and one sample Past Quote.
 *
 * Safe to call multiple times: skips seeding if an active sample Service
 * already exists.
 */
export async function seedSampleCorpus(): Promise<void> {
  const db = getDb()

  const existing = await db
    .select({ id: schema.services.id })
    .from(schema.services)
    .where(eq(schema.services.active, true))
    .limit(1)

  if (existing.length > 0) {
    return
  }

  const serviceId = await createService("system.seed", {
    name: "Brand Strategy Sprint",
    description:
      "A two-week focused engagement to define positioning, messaging hierarchy, and a 90-day activation plan for a client brand.",
    typicalDeliverables: [
      "Positioning framework",
      "Messaging hierarchy",
      "90-day activation roadmap",
      "Stakeholder presentation",
    ],
    priceSignal: "$15,000–$25,000",
    timelineSignal: "2 weeks",
    active: true,
  })

  await importPastQuote("system.seed", {
    serviceId,
    scopeSummary:
      "Brand strategy sprint for a B2B SaaS company repositioning from product-led to enterprise sales.",
    finalPrice: "$22,000",
    timeline: "2 weeks",
    tags: ["brand strategy", "b2b saas", "positioning", "enterprise"],
  })
}
