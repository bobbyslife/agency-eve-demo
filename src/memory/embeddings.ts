/**
 * Embedding generation for Client Memory and the Quote corpus.
 *
 * Production usage is configurable via the `EMBEDDING_SOURCE` environment
 * variable. The default (`stub`) returns a deterministic, non-semantic vector so
 * that tests and local development run without an embedding provider. Setting
 * `EMBEDDING_SOURCE=gateway` generates real embeddings through the Vercel AI
 * Gateway (`EMBEDDING_MODEL`, default `openai/text-embedding-3-small`).
 */

import { embed } from "ai"
import { env } from "../env"
import { aiTelemetry } from "../observability/langfuse"

/** Dimension of the production embedding model and the deterministic stub. */
export const EMBEDDING_DIMENSION = 1536

/**
 * Default gateway embedding model. `text-embedding-3-small` is natively 1536
 * dimensions, matching the pgvector columns and HNSW indexes in the schema, so
 * switching from the stub needs no migration or reindex.
 */
export const DEFAULT_EMBEDDING_MODEL = "openai/text-embedding-3-small"

/**
 * Generate an embedding for the given text.
 *
 * With `EMBEDDING_SOURCE=gateway`, generates a real embedding through the Vercel
 * AI Gateway and validates its dimension. Otherwise returns a deterministic,
 * non-semantic stub.
 *
 * The stub is NOT semantically meaningful, so it must never run in production:
 * silently swapping semantic retrieval for a character-frequency hash would
 * quietly break every Client Memory / corpus similarity search. So when the stub
 * would otherwise be used in production, this fails loudly instead.
 */
export async function generateEmbedding(text: string): Promise<readonly number[]> {
  if (env.EMBEDDING_SOURCE === "gateway") {
    return gatewayEmbedding(text)
  }
  if (isProduction()) {
    throw new Error(
      "EMBEDDING_SOURCE is not 'gateway' in production; refusing to fall back to the non-semantic " +
        "embedding stub. Set EMBEDDING_SOURCE=gateway (and run `npm run db:reembed` once).",
    )
  }
  return deterministicEmbedding(text)
}

function isProduction(): boolean {
  return process.env["VERCEL"] === "1" || process.env["NODE_ENV"] === "production"
}

async function gatewayEmbedding(text: string): Promise<readonly number[]> {
  const { embedding } = await embed({
    model: env.EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL,
    value: text,
    telemetry: aiTelemetry("memory-embedding"),
  })

  if (embedding.length !== EMBEDDING_DIMENSION) {
    throw new Error(
      `Embedding model returned ${embedding.length} dimensions; expected ${EMBEDDING_DIMENSION}. ` +
        "Set EMBEDDING_MODEL to a 1536-dimension model or update the pgvector schema dimension.",
    )
  }
  return embedding
}

/**
 * Deterministic, normalized embedding for tests and local development.
 *
 * Not semantically meaningful, but stable and cheap. Two identical inputs
 * produce identical outputs, and cosine similarity scores are well-defined.
 */
export function deterministicEmbedding(text: string): readonly number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSION).fill(0)
  for (let i = 0; i < text.length; i++) {
    const index = i % EMBEDDING_DIMENSION
    vector[index] = (vector[index] ?? 0) + text.charCodeAt(i) / 1000
  }
  return normalizeVector(vector)
}

function normalizeVector(vector: readonly number[]): readonly number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
  if (magnitude === 0) {
    return vector
  }
  return vector.map((value) => value / magnitude)
}
