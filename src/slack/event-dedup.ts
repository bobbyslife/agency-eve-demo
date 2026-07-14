/**
 * Durable at-most-once claim for inbound Slack events (ADR-0007).
 *
 * Slack retries event deliveries and Agency runs on serverless compute where
 * several cold-start instances can receive the same event at once. This module
 * hides the `processed_slack_events` table behind a narrow store so the channel
 * route can ask one question — "is this delivery mine to process?" — without
 * knowing about Drizzle. The claim is a single unique insert keyed by Slack's
 * `event_id`: the first writer wins and processes the event; every retry or
 * concurrent duplicate loses the insert and is dropped.
 *
 * The store is injectable to keep `claimEvent` unit-testable without a
 * database, mirroring `lifecycle/manager.ts`.
 */

import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"

/**
 * Narrow persistence seam for event dedup. `claim` attempts to record the
 * `event_id` and reports whether this caller won the claim.
 */
export interface EventDedupStore {
  /** Insert `eventId`; return `true` if newly claimed, `false` if already present. */
  claim(eventId: string): Promise<boolean>
}

/**
 * Create a Drizzle-backed {@link EventDedupStore} for production use.
 *
 * `claim` inserts the `event_id` primary key with `onConflictDoNothing` and
 * inspects the returned rows: a non-empty result means this insert won (first
 * delivery), an empty result means the row already existed (duplicate). The
 * uniqueness check therefore happens atomically in Postgres, so concurrent
 * cold-start instances racing on the same event resolve to exactly one winner.
 */
export function createDrizzleEventDedupStore(db: Db): EventDedupStore {
  return {
    async claim(eventId: string): Promise<boolean> {
      const rows = await db
        .insert(schema.processedSlackEvents)
        .values({ eventId })
        .onConflictDoNothing()
        .returning({ eventId: schema.processedSlackEvents.eventId })

      return rows.length > 0
    },
  }
}

/**
 * Default Drizzle-backed store used by production code. Lazily resolves the
 * shared database client so importing this module never opens a connection.
 */
export function getDefaultEventDedupStore(): EventDedupStore {
  return createDrizzleEventDedupStore(getDb())
}

/**
 * Durably claim a Slack event for processing.
 *
 * Returns `true` the first time an `event_id` is seen and `false` for every
 * subsequent retry or concurrent duplicate, so callers process each event at
 * most once.
 */
export async function claimEvent(
  eventId: string,
  store: EventDedupStore = getDefaultEventDedupStore(),
): Promise<boolean> {
  return store.claim(eventId)
}
