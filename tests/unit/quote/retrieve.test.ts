import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import { getDb } from "../../../src/db/client"
import { generateEmbedding } from "../../../src/memory/embeddings"
import {
  briefToQuery,
  retrieveCorpus,
  retrievePastQuotes,
  retrieveServices,
} from "../../../src/quote/retrieve"
import { BriefId, RequestId } from "../../../src/shared/types"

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
  select: Mock
  selectFrom: Mock
  selectFromWhere: Mock
  selectFromWhereOrderByLimit: Mock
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

  return {
    select,
    selectFrom,
    selectFromWhere: finalResult,
    selectFromWhereOrderByLimit: finalResult,
  }
}

function makeBrief(overrides: { goal?: string; serviceCategory?: string } = {}) {
  return {
    id: BriefId("brief-1"),
    requestId: RequestId("req-1"),
    goal: overrides.goal ?? "Build a brand strategy",
    serviceCategory: overrides.serviceCategory ?? "brand strategy",
    deliverables: "Positioning framework and messaging",
    deadline: "End of quarter",
    budgetSignal: "$20k–$30k",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

describe("Quote retrieval", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("briefToQuery", () => {
    it("combines Brief fields into a query string", () => {
      const query = briefToQuery(makeBrief())

      expect(query).toContain("Build a brand strategy")
      expect(query).toContain("brand strategy")
      expect(query).toContain("$20k–$30k")
    })
  })

  describe("retrieveServices", () => {
    it("returns active services ordered by similarity", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "svc-1",
          name: "Brand Strategy Sprint",
          description: "Brand positioning.",
          typicalDeliverables: ["Positioning framework"],
          priceSignal: "$15k–$25k",
          timelineSignal: "2 weeks",
          active: true,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
          distance: 0.1,
        },
      ])

      const services = await retrieveServices({ query: "brand strategy" })

      expect(generateEmbedding).toHaveBeenCalledWith("brand strategy")
      expect(services).toHaveLength(1)
      expect(services[0]?.name).toBe("Brand Strategy Sprint")
      expect(services[0]?.relevanceScore).toBe(0.9)
    })
  })

  describe("retrievePastQuotes", () => {
    it("returns past quotes ordered by similarity", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "pq-1",
          clientId: null,
          serviceId: "svc-1",
          scopeSummary: "Brand strategy for B2B SaaS.",
          finalPrice: "$22k",
          timeline: "2 weeks",
          tags: ["b2b saas"],
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
          distance: 0.2,
        },
      ])

      const quotes = await retrievePastQuotes({ query: "brand strategy" })

      expect(quotes).toHaveLength(1)
      expect(quotes[0]?.scopeSummary).toBe("Brand strategy for B2B SaaS.")
      expect(quotes[0]?.relevanceScore).toBe(0.8)
    })
  })

  describe("retrieveCorpus", () => {
    it("retrieves services and past quotes for a Brief", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValueOnce([
        {
          id: "svc-1",
          name: "Brand Strategy Sprint",
          description: "Brand positioning.",
          typicalDeliverables: [],
          priceSignal: null,
          timelineSignal: null,
          active: true,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
          distance: 0.1,
        },
      ])
      mockDb.selectFromWhereOrderByLimit.mockResolvedValueOnce([
        {
          id: "pq-1",
          clientId: null,
          serviceId: null,
          scopeSummary: "Past brand strategy.",
          finalPrice: "$22k",
          timeline: "2 weeks",
          tags: [],
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
          distance: 0.2,
        },
      ])

      const corpus = await retrieveCorpus(makeBrief())

      expect(corpus.services).toHaveLength(1)
      expect(corpus.pastQuotes).toHaveLength(1)
      expect(corpus.services[0]?.relevanceScore).toBe(0.9)
      expect(corpus.pastQuotes[0]?.relevanceScore).toBe(0.8)
    })
  })
})
