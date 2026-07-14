/**
 * Re-embed all vector-backed rows with the currently configured embedding
 * provider.
 *
 * Rows written while `EMBEDDING_SOURCE=stub` hold deterministic, non-semantic
 * vectors. After switching to `EMBEDDING_SOURCE=gateway`, those old vectors are
 * meaningless and must be regenerated or similarity search stays broken for
 * existing data. This script regenerates embeddings for every Client Memory,
 * Service, and Past Quote row using the same text the writers embed.
 *
 * Usage:
 *   EMBEDDING_SOURCE=gateway npx tsx scripts/reembed.ts
 *
 * Requires DATABASE_URL and (for the gateway) AI_GATEWAY_API_KEY or Vercel OIDC.
 * Idempotent: re-running simply recomputes the same vectors.
 */
import { getDb } from "../src/db/client"
import * as schema from "../src/db/schema"
import { pastQuoteEmbeddingText, serviceEmbeddingText } from "../src/corpus/manager"
import { generateEmbedding } from "../src/memory/embeddings"
import { env } from "../src/env"
import { eq } from "drizzle-orm"

async function reembed(): Promise<void> {
  if (env.EMBEDDING_SOURCE !== "gateway") {
    console.warn(
      "EMBEDDING_SOURCE is not 'gateway'; this will re-write deterministic stub vectors. " +
        "Set EMBEDDING_SOURCE=gateway to backfill real embeddings.",
    )
  }

  const db = getDb()
  let updated = 0

  const memories = await db
    .select({ id: schema.clientMemory.id, content: schema.clientMemory.content })
    .from(schema.clientMemory)
  for (const row of memories) {
    const embedding = await generateEmbedding(row.content)
    await db
      .update(schema.clientMemory)
      .set({ embedding: [...embedding] })
      .where(eq(schema.clientMemory.id, row.id))
    updated++
  }
  console.log(`Re-embedded ${memories.length} Client Memory rows`)

  const services = await db
    .select({
      id: schema.services.id,
      name: schema.services.name,
      description: schema.services.description,
      typicalDeliverables: schema.services.typicalDeliverables,
    })
    .from(schema.services)
  for (const row of services) {
    const text = serviceEmbeddingText({
      name: row.name,
      description: row.description,
      typicalDeliverables: Array.isArray(row.typicalDeliverables)
        ? (row.typicalDeliverables as string[])
        : [],
    })
    const embedding = await generateEmbedding(text)
    await db
      .update(schema.services)
      .set({ embedding: [...embedding] })
      .where(eq(schema.services.id, row.id))
    updated++
  }
  console.log(`Re-embedded ${services.length} Service rows`)

  const pastQuotes = await db
    .select({
      id: schema.pastQuotes.id,
      scopeSummary: schema.pastQuotes.scopeSummary,
      timeline: schema.pastQuotes.timeline,
      tags: schema.pastQuotes.tags,
    })
    .from(schema.pastQuotes)
  for (const row of pastQuotes) {
    const text = pastQuoteEmbeddingText({
      scopeSummary: row.scopeSummary,
      timeline: row.timeline,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    })
    const embedding = await generateEmbedding(text)
    await db
      .update(schema.pastQuotes)
      .set({ embedding: [...embedding] })
      .where(eq(schema.pastQuotes.id, row.id))
    updated++
  }
  console.log(`Re-embedded ${pastQuotes.length} Past Quote rows`)

  console.log(`Done. Updated ${updated} rows total.`)
}

reembed()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Re-embed failed:", error)
    process.exit(1)
  })
