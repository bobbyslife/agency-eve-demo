/**
 * Review thread persistence.
 *
 * Stores the mapping between a Propaganda Workspace review thread and the
 * Request it belongs to, so admin actions can be resolved back to the right
 * Request.
 */

import { and, eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { RequestId } from "../shared/types"
import { RequestId as makeRequestId } from "../shared/types"

export interface ReviewThreadCoords {
  readonly channelId: string
  readonly threadId: string
  readonly messageId: string
}

export interface ReviewThreadStore {
  readonly saveReviewThread: (requestId: RequestId, coords: ReviewThreadCoords) => Promise<void>
  readonly findRequestByReviewThread: (
    channelId: string,
    threadId: string,
  ) => Promise<RequestId | undefined>
}

export async function saveReviewThread(
  requestId: RequestId,
  coords: ReviewThreadCoords,
): Promise<void> {
  const db = getDb()

  await db.insert(schema.reviewThreads).values({
    requestId,
    channelId: coords.channelId,
    threadId: coords.threadId,
    messageId: coords.messageId,
  })
}

export async function findRequestByReviewThread(
  channelId: string,
  threadId: string,
): Promise<RequestId | undefined> {
  const db = getDb()

  const rows = await db
    .select({ requestId: schema.reviewThreads.requestId })
    .from(schema.reviewThreads)
    .where(
      and(
        eq(schema.reviewThreads.channelId, channelId),
        eq(schema.reviewThreads.threadId, threadId),
      ),
    )
    .limit(1)

  const row = rows[0]
  return row ? makeRequestId(row.requestId) : undefined
}

export function createDrizzleReviewThreadStore(): ReviewThreadStore {
  return {
    saveReviewThread,
    findRequestByReviewThread,
  }
}
