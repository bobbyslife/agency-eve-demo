import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import { getDb } from "../../../src/db/client"
import { generateEmbedding } from "../../../src/memory/embeddings"
import {
  deleteMemory,
  getMemoryById,
  getRelevantMemory,
  listMemoryForClient,
  saveMemory,
  updateMemory,
} from "../../../src/memory/store"
import { ClientId, MemoryId } from "../../../src/shared/types"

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
  selectFromWhereLimit: Mock
  selectFromWhereOrderByLimit: Mock
  update: Mock
  updateSetWhere: Mock
  delete: Mock
  deleteWhere: Mock
}

function createMockDb(): MockDb {
  const selectFromWhereLimit = vi.fn(() => Promise.resolve([]))
  const selectFromWhereOrderByLimit = vi.fn(() => Promise.resolve([]))
  const selectFromWhere = vi.fn(() => ({
    orderBy: vi.fn(() => ({
      limit: selectFromWhereOrderByLimit,
    })),
    limit: selectFromWhereLimit,
  }))
  const selectFrom = vi.fn(() => ({
    where: selectFromWhere,
  }))
  const select = vi.fn(() => ({
    from: selectFrom,
  }))

  const insertValues = vi.fn(() => ({
    returning: vi.fn(() => Promise.resolve([{ id: "mem-123" }])),
  }))
  const insert = vi.fn(() => ({
    values: insertValues,
  }))

  const updateSetWhere = vi.fn(() => Promise.resolve())
  const updateSet = vi.fn(() => ({
    where: updateSetWhere,
  }))
  const update = vi.fn(() => ({
    set: updateSet,
  }))

  const deleteWhere = vi.fn(() => Promise.resolve())
  const deleteFn = vi.fn(() => ({
    where: deleteWhere,
  }))

  return {
    insert,
    insertValues,
    select,
    selectFromWhereLimit,
    selectFromWhereOrderByLimit,
    update,
    updateSetWhere,
    delete: deleteFn,
    deleteWhere,
  }
}

describe("Client Memory store", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("saveMemory", () => {
    it("generates an embedding and inserts a memory row", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      const memoryId = await saveMemory({
        clientId: ClientId("client-1"),
        content: "Budget ceiling is $50k.",
        source: "conversation.confirmed",
      })

      expect(generateEmbedding).toHaveBeenCalledWith("Budget ceiling is $50k.")
      expect(memoryId).toBe("mem-123")
      expect(mockDb.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          clientId: "client-1",
          content: "Budget ceiling is $50k.",
          source: "conversation.confirmed",
          embedding: TEST_EMBEDDING,
        }),
      )
    })
  })

  describe("getRelevantMemory", () => {
    it("returns snippets ordered by vector similarity", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "mem-1",
          content: "Budget ceiling is $50k.",
          source: "conversation.confirmed",
          distance: 0.1,
        },
        {
          id: "mem-2",
          content: "Deadline is Q3.",
          source: "conversation.confirmed",
          distance: 0.4,
        },
      ])

      const snippets = await getRelevantMemory(ClientId("client-1"), "budget", 3)

      expect(generateEmbedding).toHaveBeenCalledWith("budget")
      expect(snippets).toHaveLength(2)
      expect(snippets[0]).toMatchObject({
        memoryId: "mem-1",
        content: "Budget ceiling is $50k.",
        source: "conversation.confirmed",
        relevanceScore: 0.9,
      })
      expect(snippets[1]?.relevanceScore).toBe(0.6)
    })
  })

  describe("getMemoryById", () => {
    it("returns the memory row when it exists", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "mem-1",
          clientId: "client-1",
          content: "Budget ceiling is $50k.",
          source: "conversation.confirmed",
          sourceUrl: null,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      const memory = await getMemoryById(MemoryId("mem-1"))

      expect(memory.id).toBe("mem-1")
      expect(memory.clientId).toBe("client-1")
      expect(memory.content).toBe("Budget ceiling is $50k.")
      expect(memory.source).toBe("conversation.confirmed")
    })
  })

  describe("updateMemory", () => {
    it("updates content and regenerates the embedding", async () => {
      mockEmbedding()
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "mem-1",
          clientId: "client-1",
          content: "Old content.",
          source: "slack.workspace.metadata",
          sourceUrl: null,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await updateMemory("admin-1", MemoryId("mem-1"), {
        content: "Updated content.",
        source: "admin.confirmed",
      })

      expect(generateEmbedding).toHaveBeenCalledWith("Updated content.")
      expect(mockDb.updateSetWhere).toHaveBeenCalled()
    })
  })

  describe("deleteMemory", () => {
    it("deletes the memory row", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereLimit.mockResolvedValue([
        {
          id: "mem-1",
          clientId: "client-1",
          content: "Budget ceiling is $50k.",
          source: "conversation.confirmed",
          sourceUrl: null,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      await deleteMemory("admin-1", MemoryId("mem-1"))

      expect(mockDb.deleteWhere).toHaveBeenCalled()
    })
  })

  describe("listMemoryForClient", () => {
    it("returns memory rows for a client", async () => {
      const mockDb = createMockDb()
      vi.mocked(getDb).mockReturnValue(mockDb as never)

      mockDb.selectFromWhereOrderByLimit.mockResolvedValue([
        {
          id: "mem-1",
          clientId: "client-1",
          content: "Budget ceiling is $50k.",
          source: "conversation.confirmed",
          sourceUrl: null,
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ])

      const rows = await listMemoryForClient(ClientId("client-1"))

      expect(rows).toHaveLength(1)
      expect(rows[0]?.content).toBe("Budget ceiling is $50k.")
    })
  })
})
