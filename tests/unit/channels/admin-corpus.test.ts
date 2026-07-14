import { beforeEach, describe, expect, it, vi } from "vitest"
import corpusAdminChannel from "../../../agent/channels/admin-corpus"
import * as manager from "../../../src/corpus/manager"
import { createMockRequest, dispatch, findRoute } from "./test-utils"

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    PROPAGANDA_ADMIN_USER_IDS: "",
  } as Record<string, string | undefined>,
}))

vi.mock("../../../src/env", () => ({
  env: mockEnv,
}))

vi.mock("../../../src/permissions/admin", () => ({
  createCompositeAdminResolver: vi.fn(() => ({
    isAdmin: vi.fn(async (userId: string) => userId === "U-ADMIN-1"),
  })),
  createDbAdminStore: vi.fn(),
}))

vi.mock("../../../src/corpus/manager", () => ({
  createService: vi.fn(),
  updateService: vi.fn(),
  deactivateService: vi.fn(),
  getServiceById: vi.fn(),
  listServices: vi.fn(),
  importPastQuote: vi.fn(),
  updatePastQuote: vi.fn(),
  getPastQuoteById: vi.fn(),
  listPastQuotes: vi.fn(),
  listPendingSuggestions: vi.fn(),
  reviewCorpusSuggestion: vi.fn(),
}))

describe("Corpus Admin channel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnv["PROPAGANDA_ADMIN_USER_IDS"] = "U-ADMIN-1"
  })

  it("rejects requests without x-agency-actor header", async () => {
    const req = createMockRequest("GET", "/admin/services")
    const res = await dispatch(findRoute(corpusAdminChannel, "GET", "/admin/services"), req)

    expect(res.status).toBe(403)
  })

  it("rejects non-admin actors", async () => {
    const req = createMockRequest("GET", "/admin/services", {
      headers: { "x-agency-actor": "U-NOT-ADMIN" },
    })
    const res = await dispatch(findRoute(corpusAdminChannel, "GET", "/admin/services"), req)

    expect(res.status).toBe(403)
  })

  it("lists services for an admin", async () => {
    vi.mocked(manager.listServices).mockResolvedValue([
      {
        id: "svc-1" as never,
        name: "Brand Strategy Sprint",
        description: "Brand positioning.",
        typicalDeliverables: [],
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    const req = createMockRequest("GET", "/admin/services", {
      headers: { "x-agency-actor": "U-ADMIN-1" },
    })
    const res = await dispatch(findRoute(corpusAdminChannel, "GET", "/admin/services"), req)
    const body = (await res.json()) as { services?: unknown[] }

    expect(res.status).toBe(200)
    expect(body.services).toHaveLength(1)
  })

  it("creates a service for an admin", async () => {
    vi.mocked(manager.createService).mockResolvedValue("svc-1" as never)

    const req = createMockRequest("POST", "/admin/services", {
      headers: { "x-agency-actor": "U-ADMIN-1", "content-type": "application/json" },
      body: {
        name: "Brand Strategy Sprint",
        description: "Brand positioning.",
      },
    })
    const res = await dispatch(findRoute(corpusAdminChannel, "POST", "/admin/services"), req)
    const body = (await res.json()) as { id?: string }

    expect(res.status).toBe(201)
    expect(body.id).toBe("svc-1")
    expect(manager.createService).toHaveBeenCalledWith(
      "U-ADMIN-1",
      expect.objectContaining({ name: "Brand Strategy Sprint" }),
    )
  })

  it("imports a past quote for an admin", async () => {
    vi.mocked(manager.importPastQuote).mockResolvedValue("pq-1" as never)

    const req = createMockRequest("POST", "/admin/past-quotes", {
      headers: { "x-agency-actor": "U-ADMIN-1", "content-type": "application/json" },
      body: {
        scopeSummary: "Brand strategy for B2B SaaS.",
        finalPrice: "$22k",
        timeline: "2 weeks",
      },
    })
    const res = await dispatch(findRoute(corpusAdminChannel, "POST", "/admin/past-quotes"), req)
    const body = (await res.json()) as { id?: string }

    expect(res.status).toBe(201)
    expect(body.id).toBe("pq-1")
  })

  it("reviews a corpus suggestion for an admin", async () => {
    vi.mocked(manager.reviewCorpusSuggestion).mockResolvedValue(undefined)

    const req = createMockRequest("POST", "/admin/corpus-suggestions/sug-1/review", {
      headers: { "x-agency-actor": "U-ADMIN-1", "content-type": "application/json" },
      body: { decision: "approved" },
    })
    const res = await dispatch(
      findRoute(corpusAdminChannel, "POST", "/admin/corpus-suggestions/sug-1/review"),
      req,
    )

    expect(res.status).toBe(200)
    expect(manager.reviewCorpusSuggestion).toHaveBeenCalledWith("U-ADMIN-1", "sug-1", "approved")
  })
})
