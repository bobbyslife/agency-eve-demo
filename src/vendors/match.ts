/**
 * Vendor matching.
 *
 * Matches a confirmed Brief to the Vendors that should be invited to quote,
 * based on the Services each Vendor provides.
 */

import { and, eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { Brief, Vendor, VendorId } from "../shared/types"
import { VendorId as makeVendorId } from "../shared/types"

export interface VendorMatchDeps {
  readonly findVendorById: (vendorId: VendorId) => Promise<Vendor | undefined>
  readonly findVendorsByService: (serviceName: string) => Promise<readonly Vendor[]>
  readonly findDefaultVendors: () => Promise<readonly Vendor[]>
}

/**
 * Find all Vendors that can fulfil the given Brief.
 *
 * If the Brief includes a serviceCategory, match active Vendors that offer a
 * Service whose name overlaps with that category. Otherwise fall back to all
 * active Vendors.
 */
export async function findVendorsForBrief(
  brief: Brief,
  deps: VendorMatchDeps = defaultVendorMatchDeps(),
): Promise<readonly Vendor[]> {
  if (brief.serviceCategory && brief.serviceCategory.trim().length > 0) {
    return deps.findVendorsByService(brief.serviceCategory)
  }

  return deps.findDefaultVendors()
}

/**
 * Load a single Vendor by id.
 */
export async function findVendorById(vendorId: VendorId): Promise<Vendor | undefined> {
  const db = getDb()

  const rows = await db
    .select({
      id: schema.vendors.id,
      name: schema.vendors.name,
      slackWorkspaceId: schema.vendors.slackWorkspaceId,
      reviewChannelId: schema.vendors.reviewChannelId,
      active: schema.vendors.active,
      createdAt: schema.vendors.createdAt,
      updatedAt: schema.vendors.updatedAt,
    })
    .from(schema.vendors)
    .where(eq(schema.vendors.id, vendorId as string))
    .limit(1)

  const row = rows[0]
  return row ? rowToVendor(row) : undefined
}

function defaultVendorMatchDeps(): VendorMatchDeps {
  return {
    findVendorById,
    findVendorsByService: async (serviceName: string) => {
      const db = getDb()

      const rows = await db
        .select({
          id: schema.vendors.id,
          name: schema.vendors.name,
          slackWorkspaceId: schema.vendors.slackWorkspaceId,
          reviewChannelId: schema.vendors.reviewChannelId,
          active: schema.vendors.active,
          createdAt: schema.vendors.createdAt,
          updatedAt: schema.vendors.updatedAt,
        })
        .from(schema.vendors)
        .innerJoin(schema.vendorServices, eq(schema.vendors.id, schema.vendorServices.vendorId))
        .innerJoin(schema.services, eq(schema.vendorServices.serviceId, schema.services.id))
        .where(
          and(
            eq(schema.vendors.active, true),
            eq(schema.vendorServices.active, true),
            eq(schema.services.active, true),
          ),
        )

      const normalizedQuery = serviceName.toLowerCase()
      return rows
        .filter(
          (row) =>
            row.name.toLowerCase().includes(normalizedQuery) ||
            normalizedQuery.includes(row.name.toLowerCase()),
        )
        .map(rowToVendor)
    },

    findDefaultVendors: async () => {
      const db = getDb()

      const rows = await db
        .select({
          id: schema.vendors.id,
          name: schema.vendors.name,
          slackWorkspaceId: schema.vendors.slackWorkspaceId,
          reviewChannelId: schema.vendors.reviewChannelId,
          active: schema.vendors.active,
          createdAt: schema.vendors.createdAt,
          updatedAt: schema.vendors.updatedAt,
        })
        .from(schema.vendors)
        .where(eq(schema.vendors.active, true))

      return rows.map(rowToVendor)
    },
  }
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
