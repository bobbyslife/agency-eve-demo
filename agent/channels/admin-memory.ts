/**
 * Admin channel for viewing and editing Client Memory.
 *
 * Migrates the legacy Hono-based memory admin app (`src/admin/memory.ts`) onto
 * eve/channels. Routes remain guarded by the same admin permission check and
 * `x-agency-actor` header.
 */

import { DELETE, defineChannel, GET, PUT } from "eve/channels"
import { z } from "zod"
import {
  deleteMemory,
  getMemoryById,
  listMemoryForClient,
  updateMemory,
} from "../../src/memory/store.js"
import { createCompositeAdminResolver, createDbAdminStore } from "../../src/permissions/admin.js"
import { createPermissionsGuard } from "../../src/permissions/guard.js"
import {
  handleAdminRoute,
  jsonResponse,
  parseJsonBody,
  requireParam,
} from "../../src/shared/admin-channel.js"
import { ClientId, MemoryId } from "../../src/shared/types.js"

const updateMemorySchema = z.object({
  content: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  sourceUrl: z.string().url().optional(),
})

function createGuard() {
  return createPermissionsGuard(createCompositeAdminResolver(createDbAdminStore()))
}

export default defineChannel({
  routes: [
    GET("/admin/clients/:clientId/memory", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const clientId = ClientId(requireParam(args.params, "clientId"))
        const memory = await listMemoryForClient(clientId)
        return jsonResponse({ memory })
      }),
    ),

    GET("/admin/memory/:memoryId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const memoryId = MemoryId(requireParam(args.params, "memoryId"))
        const memory = await getMemoryById(memoryId)
        return jsonResponse({ memory })
      }),
    ),

    PUT("/admin/memory/:memoryId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const memoryId = MemoryId(requireParam(args.params, "memoryId"))
        const updates = await parseJsonBody(req, updateMemorySchema)

        await updateMemory(actor, memoryId, updates)
        return jsonResponse({ ok: true })
      }),
    ),

    DELETE("/admin/memory/:memoryId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const memoryId = MemoryId(requireParam(args.params, "memoryId"))
        await deleteMemory(actor, memoryId)
        return jsonResponse({ ok: true })
      }),
    ),
  ],
})
