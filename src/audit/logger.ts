/**
 * Audit Logger.
 *
 * Records actions into the `request_activity` table. The logger is intentionally
 * generic (`targetType` + `targetId`) so it can record activity against
 * Requests, Client Memory, Quotes, and other domain entities.
 */

import { getDb } from "../db/client"
import * as schema from "../db/schema"

export interface LogInput {
  readonly actor: string
  readonly action: string
  readonly targetType: string
  readonly targetId: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

/**
 * Write an audit log entry.
 *
 * When `targetType` is `"request"`, the `targetId` is also stored as the
 * foreign-key `requestId` so the entry is linked to the Request timeline.
 */
export async function log(
  actor: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata?: Readonly<Record<string, unknown>>,
): Promise<void> {
  const db = getDb()

  const requestId: string | null = targetType === "request" ? targetId : null

  await db.insert(schema.requestActivity).values({
    requestId,
    actor,
    action,
    targetType,
    targetId,
    metadata: metadata ?? {},
  })
}
