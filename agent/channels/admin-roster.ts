/**
 * Admin channel for managing the Propaganda Admin roster.
 *
 * Migrates the legacy Hono-based admin roster app (`src/admin/admins.ts`) onto
 * eve/channels. Admin membership is still stored in the `propaganda_admins`
 * table and the same composite resolver (database roster + legacy env fallback)
 * is used for the guard.
 */

import { DELETE, defineChannel, GET, POST } from "eve/channels"
import { z } from "zod"
import { createCompositeAdminResolver, createDbAdminStore } from "../../src/permissions/admin.js"
import { createPermissionsGuard } from "../../src/permissions/guard.js"
import { handleAdminRoute, jsonResponse, parseJsonBody } from "../../src/shared/admin-channel.js"

const createAdminSchema = z.object({
  userId: z.string().min(1),
  label: z.string().optional(),
})

const removeAdminSchema = z.object({
  userId: z.string().min(1),
})

function createAdminTools() {
  const store = createDbAdminStore()
  const guard = createPermissionsGuard(createCompositeAdminResolver(store))
  return { guard, store }
}

export default defineChannel({
  routes: [
    GET("/admin/admins", async (req) =>
      handleAdminRoute(req, async (actor) => {
        const { guard, store } = createAdminTools()
        await guard.requireAdmin(actor)

        const admins = await store.listAdmins()
        return jsonResponse({ admins })
      }),
    ),

    POST("/admin/admins", async (req) =>
      handleAdminRoute(req, async (actor) => {
        const { guard, store } = createAdminTools()
        await guard.requireAdmin(actor)

        const input = await parseJsonBody(req, createAdminSchema)
        const id = await store.addAdmin(actor, input.userId, input.label)
        return jsonResponse({ id }, 201)
      }),
    ),

    DELETE("/admin/admins", async (req) =>
      handleAdminRoute(req, async (actor) => {
        const { guard, store } = createAdminTools()
        await guard.requireAdmin(actor)

        const body = await parseJsonBody(req, removeAdminSchema)
        await store.removeAdmin(actor, body.userId)
        return jsonResponse({ ok: true })
      }),
    ),
  ],
})
