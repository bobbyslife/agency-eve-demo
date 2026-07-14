/**
 * Propaganda house vendor.
 *
 * Agency has no external vendor pool yet: Propaganda quotes its own work. Quotes
 * still carry a `vendorId` (a NOT NULL foreign key), so we keep a single
 * canonical "Propaganda" vendor row and draft every Quote against it. This is
 * find-or-create, so the first confirmed Brief seeds the row lazily and every
 * later Quote reuses it.
 */

import { eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { Vendor } from "../shared/types"
import { VendorId as makeVendorId } from "../shared/types"

export const HOUSE_VENDOR_NAME = "Propaganda"

/**
 * Return the Propaganda house vendor, creating it on first use.
 */
export async function ensureHouseVendor(): Promise<Vendor> {
  const db = getDb()

  const existing = await db
    .select()
    .from(schema.vendors)
    .where(eq(schema.vendors.name, HOUSE_VENDOR_NAME))
    .limit(1)

  const found = existing[0]
  if (found) {
    return rowToVendor(found)
  }

  const inserted = await db.insert(schema.vendors).values({ name: HOUSE_VENDOR_NAME }).returning()

  const row = inserted[0]
  if (!row) {
    throw new Error("Failed to create the Propaganda house vendor")
  }
  return rowToVendor(row)
}

function rowToVendor(row: {
  id: string
  name: string
  slackWorkspaceId: string | null
  reviewChannelId: string | null
  active: boolean
  createdAt: Date
  updatedAt: Date
}): Vendor {
  return {
    id: makeVendorId(row.id),
    name: row.name,
    ...(row.slackWorkspaceId ? { slackWorkspaceId: row.slackWorkspaceId } : {}),
    ...(row.reviewChannelId ? { reviewChannelId: row.reviewChannelId } : {}),
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}
