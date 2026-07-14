/**
 * Client onboarding-status persistence.
 *
 * Reads and updates whether a Client has completed the company-context
 * Onboarding Scan. This is separate from admin identity verification.
 */

import { eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { NotFoundError } from "../shared/errors"
import type { ClientId } from "../shared/types"

/**
 * Return whether the Client has completed onboarding.
 *
 * Throws NotFoundError when the Client does not exist.
 */
export async function getClientOnboardingStatus(clientId: ClientId): Promise<boolean> {
  const db = getDb()

  const rows = await db
    .select({ onboardingCompleted: schema.clients.onboardingCompleted })
    .from(schema.clients)
    .where(eq(schema.clients.id, clientId))
    .limit(1)

  const row = rows[0]
  if (!row) {
    throw new NotFoundError("Client", clientId)
  }

  return row.onboardingCompleted
}

/**
 * Mark the Client's onboarding as completed.
 *
 * Throws NotFoundError when the Client does not exist.
 */
export async function markClientOnboardingCompleted(clientId: ClientId): Promise<void> {
  const db = getDb()

  const result = await db
    .update(schema.clients)
    .set({ onboardingCompleted: true, updatedAt: new Date() })
    .where(eq(schema.clients.id, clientId))
    .returning({ id: schema.clients.id })

  if (result.length === 0) {
    throw new NotFoundError("Client", clientId)
  }
}
