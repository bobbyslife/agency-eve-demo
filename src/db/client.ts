/**
 * Typed database client factory.
 *
 * `getDb()` lazily creates a Drizzle client backed by `postgres-js`. The
 * connection string comes from `DATABASE_URL`. Callers should import `getDb`
 * and call it inside request handlers / tools rather than at module top-level.
 */

import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import { env } from "../env"
import * as schema from "./schema"

let dbInstance: ReturnType<typeof drizzle<typeof schema>> | undefined

export function getDb() {
  if (dbInstance) {
    return dbInstance
  }

  const client = postgres(env.DATABASE_URL, {
    // Serverless tuning for Vercel Fluid Compute + Neon's pooled endpoint.
    //
    // Keep the per-instance pool tiny: every warm function instance holds its
    // own pool, so a large `max` across many instances exhausts Neon's
    // connection limit.
    max: 1,
    // Release idle connections quickly. Neon scales its compute to zero after
    // inactivity; with the default `idle_timeout: null` postgres-js holds a
    // socket open across that suspension, and the next query reuses a
    // half-dead connection that stalls and fails with CONNECT_TIMEOUT.
    // Dropping idle connections forces a fresh, healthy connect each time.
    idle_timeout: 20,
    // Recycle long-lived connections so we never accumulate stale sockets.
    max_lifetime: 60 * 5,
    // Give the initial connect (including a Neon cold-start wake) headroom
    // while still failing fast enough to surface real outages.
    connect_timeout: 15,
    // Neon's pooled endpoint runs PgBouncer in transaction-pooling mode, which
    // does not support session-level prepared statements.
    prepare: false,
  })
  dbInstance = drizzle(client, { schema })
  return dbInstance
}

export type Db = ReturnType<typeof getDb>
