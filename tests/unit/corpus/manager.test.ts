import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import {
  createService,
  deactivateService,
  getPastQuoteById,
  importPastQuote,
  listPastQuotes,
  listServices,
  reviewCorpusSuggestion,
  submitCorpusSuggestion,
  updatePastQuote,
  updateService,
} from "../../../src/corpus/manager"
import { getDb } from "../../../src/db/client"
import { generateEmbedding } from "../../../src/memory/embeddings"
import { PastQuoteId, ServiceId } from "../../../src/shared/types"

vi.mock("../../../src/db/client", () => ({
  getDb: vi.fn(),
}))

vi.mock("../../../src/memory/embeddings", () => ({
  generateEmbedding: vi.fn(),
}))

const TEST_EMBEDDING = Array.from({ length: 1536 }, (_, i) => i / 1536)

function mockEmbedding() {
  vi.mocked(generateEmbedding).mockResolvedValue(TEST_EMBEDDING)
}

interface MockDb {
  insert: Mock
  insertValues: Mock
  select: Mock
  selectFrom: Mock
  selectFromWhereLimit: Mock
  selectFromWhereOrderByLimit: Mock
  update: Mock
  updateSetWhere: Mock
}

function createMockDb(): MockDb {
  const finalResult = vi.fn(() => Promise.resolve([]))

  const makeQueryBuilder = (): unknown => ({
    where: vi.fn(() => makeQueryBuilder()),
    orderBy: vi.fn(() => makeQueryBuilder()),
    limit: vi.fn(() => finalResult()),
  })

  const builder = makeQueryBuilder()
  const selectFrom = vi.fn(() => builder)
  const select = vi.fn(() => ({ from: selectFrom }))

  const insertValues = vi.fn(() => ({
    returning: vi.fn(() => Promise.resolve([{ id: "svc-123" }])),
  }))
  const insert = vi.fn(() => ({ values: insertValues }))

  const updateSetWhere = vi.fn(() => Promise.resolve())
  const updateSet = vi.fn(() => ({ where: updateSetWhere }))
  const update = vi.fn(() => ({ set: updateSet }))

  return {
    insert,
    insertValues,
    select,
    selectFrom,
    selectFromWhereLimit: finalResult,
    selectFromWhereOrderByLimit: finalResult,
    update,
    updateSetWhere,
  }
}

describe("Corpus Manager", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("createService", () => {
    it("generates an embedding and inserts a service row", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      const serviceId = await createService("admin-1", {
        name: "Brand Strategy Sprint",
        description: "Two-week brand positioning engagement.",
        typicalDeliverables: ["Positioning framework", "Messaging hierarchy"],
        priceSignal: "$15k–$25k",
        timelineSignal: "2 weeks",
      })

      expect(generateEmbedding).toHaveBeenCalled()
      expect(serviceId).toBe("svc-123")
      expect(mockDb.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Brand Strategy Sprint",
          description: "Two-week brand positioning engagement.",
          active: true,
          embedding: TEST_EMBEDDING,
        }),
      )
    })

    it("rejects empty actor", async () => {
      await expect(createService("", { name: "X", description: "Y" })).rejects.toBeInstanceOf(Error)
    })
  })

  describe("updateService", () => {
    it("updates fields and regenerates embedding when content changes", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "svc-1",
          name: "Old Name",
          description: "Old description.",
          typicalDeliverables: [],
          priceSignal: null,
          timelineSignal: null,
          active: true,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await updateService("admin-1", ServiceId("svc-1"), { name: "New Name" })

      expect(generateEmbedding).toHaveBeenCalledWith(expect.stringContaining("New Name"))
      expect(mockDb.updateSetWhere).toHaveBeenCalled()
    })
  })

  describe("deactivateService", () => {
    it("sets active to false", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "svc-1",
          name: "Name",
          description: "Description.",
          typicalDeliverables: [],
          priceSignal: null,
          timelineSignal: null,
          active: true,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await deactivateService("admin-1", ServiceId("svc-1"))

      expect(mockDb.updateSetWhere).toHaveBeenCalled()
    })
  })

  describe("listServices", () => {
    it("returns active services by default", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "svc-1",
          name: "Active Service",
          description: "Active.",
          typicalDeliverables: [],
          priceSignal: null,
          timelineSignal: null,
          active: true,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      const services = await listServices()

      expect(services).toHaveLength(1)
      expect(services[0]?.active).toBe(true)
    })
  })

  describe("importPastQuote", () => {
    it("imports a Past Quote with an embedding", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.insertValues.mockReturnValue({
        returning: vi.fn(() => Promise.resolve([{ id: "pq-123" }])),
      })

      const pastQuoteId = await importPastQuote("admin-1", {
        serviceId: ServiceId("svc-1"),
        scopeSummary: "Brand strategy for B2B SaaS.",
        finalPrice: "$22,000",
        timeline: "2 weeks",
        tags: ["brand strategy", "b2b saas"],
      })

      expect(generateEmbedding).toHaveBeenCalled()
      expect(pastQuoteId).toBe("pq-123")
      expect(mockDb.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: "svc-1",
          scopeSummary: "Brand strategy for B2B SaaS.",
          finalPrice: "$22,000",
          timeline: "2 weeks",
          embedding: TEST_EMBEDDING,
        }),
      )
    })
  })

  describe("updatePastQuote", () => {
    it("updates fields and regenerates embedding", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "pq-1",
          clientId: null,
          serviceId: null,
          scopeSummary: "Old summary.",
          finalPrice: "$10k",
          timeline: "1 week",
          tags: [],
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await updatePastQuote("admin-1", PastQuoteId("pq-1"), {
        scopeSummary: "New summary.",
      })

      expect(generateEmbedding).toHaveBeenCalledWith(expect.stringContaining("New summary."))
      expect(mockDb.updateSetWhere).toHaveBeenCalled()
    })
  })

  describe("getPastQuoteById", () => {
    it("returns the Past Quote when it exists", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "pq-1",
          clientId: null,
          serviceId: "svc-1",
          scopeSummary: "Brand strategy for B2B SaaS.",
          finalPrice: "$22,000",
          timeline: "2 weeks",
          tags: ["brand strategy"],
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      const pastQuote = await getPastQuoteById(PastQuoteId("pq-1"))

      expect(pastQuote.id).toBe("pq-1")
      expect(pastQuote.scopeSummary).toBe("Brand strategy for B2B SaaS.")
      expect(pastQuote.serviceId).toBe("svc-1")
    })
  })

  describe("listPastQuotes", () => {
    it("filters by service id", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "pq-1",
          clientId: null,
          serviceId: "svc-1",
          scopeSummary: "Brand strategy.",
          finalPrice: "$22k",
          timeline: "2 weeks",
          tags: [],
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      const quotes = await listPastQuotes({ serviceId: ServiceId("svc-1") })

      expect(quotes).toHaveLength(1)
      expect(quotes[0]?.serviceId).toBe("svc-1")
    })
  })

  describe("corpus suggestions", () => {
    it("submits a pending suggestion", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.insertValues.mockReturnValue({
        returning: vi.fn(() => Promise.resolve([{ id: "sug-1" }])),
      })

      const id = await submitCorpusSuggestion({
        type: "service",
        payload: { name: "New Service" },
        suggestedBy: "system.intake",
        reason: "Client asked for this repeatedly.",
      })

      expect(id).toBe("sug-1")
      expect(mockDb.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "service",
          status: "pending",
          suggestedBy: "system.intake",
        }),
      )
    })

    it("reviews a suggestion", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "sug-1",
          type: "service",
          payload: {},
          suggestedBy: "system.intake",
          reason: null,
          status: "pending",
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await reviewCorpusSuggestion("admin-1", "sug-1", "approved")

      expect(mockDb.updateSetWhere).toHaveBeenCalled()
    })
  })
})
