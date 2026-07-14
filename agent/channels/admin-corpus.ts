/**
 * Admin channel for curating the quote corpus.
 *
 * Migrates the legacy Hono-based corpus admin app (`src/corpus/admin.ts`) onto
 * eve/channels so the routes are discovered with the rest of the Agency
 * channels. Functionality is unchanged: services, past quotes, and corpus
 * suggestions remain guarded by the same admin permission check and
 * `x-agency-actor` header.
 */

import { DELETE, defineChannel, GET, POST, PUT } from "eve/channels"
import { z } from "zod"
import {
  createService,
  deactivateService,
  getPastQuoteById,
  getServiceById,
  importPastQuote,
  listPastQuotes,
  listPendingSuggestions,
  listServices,
  reviewCorpusSuggestion,
  updatePastQuote,
  updateService,
} from "../../src/corpus/manager.js"
import { createCompositeAdminResolver, createDbAdminStore } from "../../src/permissions/admin.js"
import { createPermissionsGuard } from "../../src/permissions/guard.js"
import {
  handleAdminRoute,
  jsonResponse,
  parseJsonBody,
  requireParam,
} from "../../src/shared/admin-channel.js"
import { ClientId, PastQuoteId, ServiceId } from "../../src/shared/types.js"

const createServiceSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  typicalDeliverables: z.array(z.string()).optional(),
  priceSignal: z.string().optional(),
  timelineSignal: z.string().optional(),
  active: z.boolean().optional(),
})

const updateServiceSchema = createServiceSchema.partial()

const importPastQuoteSchema = z.object({
  clientId: z.string().optional(),
  serviceId: z.string().optional(),
  scopeSummary: z.string().min(1),
  finalPrice: z.string().min(1),
  timeline: z.string().min(1),
  tags: z.array(z.string()).optional(),
})

const updatePastQuoteSchema = importPastQuoteSchema.partial()

const reviewSuggestionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
})

function parseBooleanQueryParam(value: string | null): boolean {
  return value === "true"
}

function createGuard() {
  return createPermissionsGuard(createCompositeAdminResolver(createDbAdminStore()))
}

export default defineChannel({
  routes: [
    GET("/admin/services", async (req) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const includeInactive = parseBooleanQueryParam(
          new URL(req.url).searchParams.get("includeInactive"),
        )
        const services = await listServices({ includeInactive })
        return jsonResponse({ services })
      }),
    ),

    GET("/admin/services/:serviceId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const serviceId = ServiceId(requireParam(args.params, "serviceId"))
        const service = await getServiceById(serviceId)
        return jsonResponse({ service })
      }),
    ),

    POST("/admin/services", async (req) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const input = await parseJsonBody(req, createServiceSchema)
        const serviceId = await createService(actor, {
          name: input.name,
          description: input.description,
          ...(input.typicalDeliverables !== undefined
            ? { typicalDeliverables: input.typicalDeliverables }
            : {}),
          ...(input.priceSignal !== undefined ? { priceSignal: input.priceSignal } : {}),
          ...(input.timelineSignal !== undefined ? { timelineSignal: input.timelineSignal } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        })
        return jsonResponse({ id: serviceId }, 201)
      }),
    ),

    PUT("/admin/services/:serviceId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const serviceId = ServiceId(requireParam(args.params, "serviceId"))
        const updates = await parseJsonBody(req, updateServiceSchema)

        await updateService(actor, serviceId, {
          ...(updates.name !== undefined ? { name: updates.name } : {}),
          ...(updates.description !== undefined ? { description: updates.description } : {}),
          ...(updates.typicalDeliverables !== undefined
            ? { typicalDeliverables: updates.typicalDeliverables }
            : {}),
          ...(updates.priceSignal !== undefined ? { priceSignal: updates.priceSignal } : {}),
          ...(updates.timelineSignal !== undefined
            ? { timelineSignal: updates.timelineSignal }
            : {}),
          ...(updates.active !== undefined ? { active: updates.active } : {}),
        })
        return jsonResponse({ ok: true })
      }),
    ),

    DELETE("/admin/services/:serviceId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const serviceId = ServiceId(requireParam(args.params, "serviceId"))
        await deactivateService(actor, serviceId)
        return jsonResponse({ ok: true })
      }),
    ),

    GET("/admin/past-quotes", async (req) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const searchParams = new URL(req.url).searchParams
        const serviceId = searchParams.get("serviceId")
        const clientId = searchParams.get("clientId")
        const quotes = await listPastQuotes({
          ...(serviceId ? { serviceId: ServiceId(serviceId) } : {}),
          ...(clientId ? { clientId: ClientId(clientId) } : {}),
        })
        return jsonResponse({ pastQuotes: quotes })
      }),
    ),

    GET("/admin/past-quotes/:pastQuoteId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const pastQuoteId = PastQuoteId(requireParam(args.params, "pastQuoteId"))
        const pastQuote = await getPastQuoteById(pastQuoteId)
        return jsonResponse({ pastQuote })
      }),
    ),

    POST("/admin/past-quotes", async (req) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const input = await parseJsonBody(req, importPastQuoteSchema)
        const pastQuoteId = await importPastQuote(actor, {
          scopeSummary: input.scopeSummary,
          finalPrice: input.finalPrice,
          timeline: input.timeline,
          ...(input.clientId !== undefined ? { clientId: ClientId(input.clientId) } : {}),
          ...(input.serviceId !== undefined ? { serviceId: ServiceId(input.serviceId) } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
        })
        return jsonResponse({ id: pastQuoteId }, 201)
      }),
    ),

    PUT("/admin/past-quotes/:pastQuoteId", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const pastQuoteId = PastQuoteId(requireParam(args.params, "pastQuoteId"))
        const updates = await parseJsonBody(req, updatePastQuoteSchema)

        await updatePastQuote(actor, pastQuoteId, {
          ...(updates.scopeSummary !== undefined ? { scopeSummary: updates.scopeSummary } : {}),
          ...(updates.finalPrice !== undefined ? { finalPrice: updates.finalPrice } : {}),
          ...(updates.timeline !== undefined ? { timeline: updates.timeline } : {}),
          ...(updates.clientId !== undefined
            ? { clientId: updates.clientId ? ClientId(updates.clientId) : null }
            : {}),
          ...(updates.serviceId !== undefined
            ? { serviceId: updates.serviceId ? ServiceId(updates.serviceId) : null }
            : {}),
          ...(updates.tags !== undefined ? { tags: updates.tags } : {}),
        })
        return jsonResponse({ ok: true })
      }),
    ),

    GET("/admin/corpus-suggestions", async (req) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const suggestions = await listPendingSuggestions()
        return jsonResponse({ suggestions })
      }),
    ),

    POST("/admin/corpus-suggestions/:suggestionId/review", async (req, args) =>
      handleAdminRoute(req, async (actor) => {
        await createGuard().requireAdmin(actor)

        const suggestionId = requireParam(args.params, "suggestionId")
        const body = await parseJsonBody(req, reviewSuggestionSchema)

        await reviewCorpusSuggestion(actor, suggestionId, body.decision)
        return jsonResponse({ ok: true })
      }),
    ),
  ],
})
