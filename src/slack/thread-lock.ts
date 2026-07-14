/**
 * Per-thread turn lease for Slack conversations.
 *
 * Event-id dedup (`event-dedup.ts`) makes each Slack delivery at-most-once, but
 * two DIFFERENT messages on the same thread still race on serverless compute:
 * both turns read the same Request state, both run an LLM call, and both post a
 * reply — which is how a thread once got two answers 8 seconds apart, the first
 * recapping a stale draft. This module serialises turns per thread with a
 * time-bounded Postgres lease (`thread_turn_locks`), chosen over advisory locks
 * because the pooled Neon endpoint runs PgBouncer in transaction-pooling mode,
 * where session-level advisory locks cannot be held across queries.
 *
 * Acquisition is one atomic upsert: insert the thread key with
 * `locked_until = now() + TTL`, and on conflict update it only where the
 * existing lease has expired. A non-empty RETURNING means this caller won. A
 * loser polls until the lease frees or its wait budget runs out; on exhaustion
 * it proceeds WITHOUT the lock (with a warning) rather than dropping the user's
 * message — a rare interleaved reply is better than a silently lost turn.
 */

import { sql } from "drizzle-orm"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"

/** Slack coordinates identifying one conversation thread. */
export interface ThreadLockKey {
  readonly slackTeamId: string
  readonly channelId: string
  readonly threadId: string
}

/**
 * How long one acquired lease lasts. Must comfortably exceed the longest
 * intake turn (memory retrieval + LLM + a bounded research pass); a crashed
 * holder blocks its thread for at most this long.
 */
const LEASE_TTL_MS = 180_000

/** Poll cadence while waiting for a held lease. */
const POLL_INTERVAL_MS = 2_000

/**
 * Total time a waiter spends polling before giving up and running unlocked.
 * Sized so a waiter behind one normal turn always gets the lease, while the
 * (waiter wait + own turn) sum stays inside the function execution ceiling.
 */
const WAIT_BUDGET_MS = 120_000

/** Narrow persistence seam so the lease is unit-testable without a database. */
export interface ThreadLockStore {
  /** Atomically claim the lease; `true` when this caller won it. */
  acquire(key: ThreadLockKey, ttlMs: number): Promise<boolean>
  /** Free the lease so the next waiter's poll can claim it. */
  release(key: ThreadLockKey): Promise<void>
}

export function createDrizzleThreadLockStore(db: Db): ThreadLockStore {
  return {
    async acquire(key: ThreadLockKey, ttlMs: number): Promise<boolean> {
      const lockedUntil = sql`now() + make_interval(secs => ${ttlMs / 1000})`
      const rows = await db
        .insert(schema.threadTurnLocks)
        .values({
          slackTeamId: key.slackTeamId,
          channelId: key.channelId,
          threadId: key.threadId,
          lockedUntil: lockedUntil as unknown as Date,
        })
        .onConflictDoUpdate({
          target: [
            schema.threadTurnLocks.slackTeamId,
            schema.threadTurnLocks.channelId,
            schema.threadTurnLocks.threadId,
          ],
          set: { lockedUntil: lockedUntil as unknown as Date },
          // Only steal the row when the existing lease has expired: a live
          // holder keeps the lock, so the update matches zero rows and the
          // caller correctly loses the claim.
          setWhere: sql`${schema.threadTurnLocks.lockedUntil} < now()`,
        })
        .returning({ threadId: schema.threadTurnLocks.threadId })

      return rows.length > 0
    },

    async release(key: ThreadLockKey): Promise<void> {
      await db
        .update(schema.threadTurnLocks)
        .set({ lockedUntil: sql`to_timestamp(0)` as unknown as Date })
        .where(
          sql`${schema.threadTurnLocks.slackTeamId} = ${key.slackTeamId}
            and ${schema.threadTurnLocks.channelId} = ${key.channelId}
            and ${schema.threadTurnLocks.threadId} = ${key.threadId}`,
        )
    },
  }
}

function getDefaultThreadLockStore(): ThreadLockStore {
  return createDrizzleThreadLockStore(getDb())
}

/** Test seam: timing knobs with production defaults. */
export interface ThreadLockOptions {
  readonly ttlMs?: number
  readonly pollIntervalMs?: number
  readonly waitBudgetMs?: number
  readonly sleep?: (ms: number) => Promise<void>
}

/**
 * Run `turn` while holding the thread's turn lease.
 *
 * Waits (polling) while another turn holds the lease. If the wait budget runs
 * out — pathological: a wedged holder plus a TTL that has not yet expired —
 * the turn runs anyway so the user's message is never dropped, and the overlap
 * is logged for observability. The lease is always released in `finally`, so a
 * turn that throws does not block its thread for the rest of the TTL.
 */
export async function withThreadTurnLock<T>(
  key: ThreadLockKey,
  turn: () => Promise<T>,
  store: ThreadLockStore = getDefaultThreadLockStore(),
  options: ThreadLockOptions = {},
): Promise<T> {
  const ttlMs = options.ttlMs ?? LEASE_TTL_MS
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS
  const waitBudgetMs = options.waitBudgetMs ?? WAIT_BUDGET_MS
  const sleep = options.sleep ?? defaultSleep

  // The lock is protective plumbing, not a gate: any store failure (table not
  // yet migrated, DB blip) fails OPEN — the turn runs unlocked rather than the
  // user's message being dropped on lock infrastructure.
  const tryAcquire = async (): Promise<boolean | "store-error"> => {
    try {
      return await store.acquire(key, ttlMs)
    } catch (error) {
      console.warn("Thread turn lock: acquire failed; running turn unlocked", {
        ...key,
        error: String(error),
      })
      return "store-error"
    }
  }

  let waited = 0
  let acquired = await tryAcquire()
  if (acquired === "store-error") {
    return turn()
  }
  while (!acquired && waited < waitBudgetMs) {
    await sleep(pollIntervalMs)
    waited += pollIntervalMs
    acquired = await tryAcquire()
    if (acquired === "store-error") {
      return turn()
    }
  }

  if (!acquired) {
    console.warn("Thread turn lock: wait budget exhausted; running turn unlocked", {
      ...key,
      waitedMs: waited,
    })
    return turn()
  }

  try {
    return await turn()
  } finally {
    // Best-effort: a failed release self-heals when the TTL expires.
    await store.release(key).catch((error) => {
      console.warn("Thread turn lock: release failed; lease will expire via TTL", {
        ...key,
        error: String(error),
      })
    })
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
