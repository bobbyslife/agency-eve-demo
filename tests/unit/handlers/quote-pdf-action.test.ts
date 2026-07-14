import { describe, expect, it, vi } from "vitest"
import { type DeliverQuotePdfDeps, deliverQuotePdf } from "../../../src/handlers/quote-pdf-action"
import { type Quote, QuoteId, RequestId, VendorId } from "../../../src/shared/types"

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QuoteId("quote-1"),
    requestId: RequestId("req-1"),
    vendorId: VendorId("vendor-1"),
    scope: "scope",
    timeline: "2 weeks",
    price: "$10k",
    tiers: [],
    assumptions: [],
    createdAt: new Date("2026-06-01T00:00:00Z"),
    updatedAt: new Date("2026-06-01T00:00:00Z"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<DeliverQuotePdfDeps> = {}): DeliverQuotePdfDeps {
  return {
    getQuoteById: vi.fn().mockResolvedValue(makeQuote()),
    resolveOwningTeamId: vi.fn().mockResolvedValue("T-CLIENT"),
    ensureQuotePdfBuffer: vi.fn().mockResolvedValue(Buffer.from("%PDF-1.4")),
    isAdminWorkspace: vi.fn().mockImplementation((teamId: string) => teamId === "T-PROP"),
    getSlackTokenForWorkspace: vi.fn().mockResolvedValue("xoxb-client"),
    uploadFileToThread: vi.fn().mockResolvedValue(undefined),
    logActivity: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("deliverQuotePdf", () => {
  it("uploads the quote PDF to the clicking channel with that workspace's token", async () => {
    const uploadFileToThread = vi.fn().mockResolvedValue(undefined)
    const deps = makeDeps({ uploadFileToThread })

    await deliverQuotePdf(
      { quoteId: QuoteId("quote-1"), channelId: "C-CLIENT", teamId: "T-CLIENT" },
      deps,
    )

    expect(uploadFileToThread).toHaveBeenCalledTimes(1)
    const call = uploadFileToThread.mock.calls[0]?.[0]
    expect(call.channelId).toBe("C-CLIENT")
    expect(call.contentType).toBe("application/pdf")
    expect(call.token).toBe("xoxb-client")
    // No thread is set — the PDF posts at the channel root.
    expect(call.threadTs).toBeUndefined()
  })

  it("refuses to deliver a quote the clicking workspace does not own", async () => {
    const uploadFileToThread = vi.fn()
    const ensureQuotePdfBuffer = vi.fn()
    const logActivity = vi.fn().mockResolvedValue(undefined)
    const deps = makeDeps({
      // Quote belongs to a different client workspace.
      resolveOwningTeamId: vi.fn().mockResolvedValue("T-OTHER"),
      uploadFileToThread,
      ensureQuotePdfBuffer,
      logActivity,
    })

    await deliverQuotePdf(
      { quoteId: QuoteId("quote-1"), channelId: "C-ATTACKER", teamId: "T-CLIENT" },
      deps,
    )

    // Never generates or posts the PDF for an unauthorized workspace.
    expect(ensureQuotePdfBuffer).not.toHaveBeenCalled()
    expect(uploadFileToThread).not.toHaveBeenCalled()
    expect(logActivity).toHaveBeenCalledWith(
      expect.any(String),
      "quote.pdf-fetch-denied",
      "quote",
      "quote-1",
      expect.objectContaining({ clickingTeamId: "T-CLIENT", owningTeamId: "T-OTHER" }),
    )
  })

  it("lets the Propaganda Workspace fetch any client's quote", async () => {
    const uploadFileToThread = vi.fn().mockResolvedValue(undefined)
    const deps = makeDeps({
      resolveOwningTeamId: vi.fn().mockResolvedValue("T-OTHER"),
      getSlackTokenForWorkspace: vi.fn().mockResolvedValue("xoxb-prop"),
      uploadFileToThread,
    })

    await deliverQuotePdf(
      { quoteId: QuoteId("quote-1"), channelId: "C-REVIEW", teamId: "T-PROP" },
      deps,
    )

    expect(uploadFileToThread).toHaveBeenCalledTimes(1)
    expect(uploadFileToThread.mock.calls[0]?.[0].token).toBe("xoxb-prop")
  })

  it("omits the token when the workspace has no install on record", async () => {
    const uploadFileToThread = vi.fn().mockResolvedValue(undefined)
    const deps = makeDeps({
      getSlackTokenForWorkspace: vi.fn().mockResolvedValue(null),
      uploadFileToThread,
    })

    await deliverQuotePdf(
      { quoteId: QuoteId("quote-1"), channelId: "C-CLIENT", teamId: "T-CLIENT" },
      deps,
    )

    expect(uploadFileToThread.mock.calls[0]?.[0]).not.toHaveProperty("token")
  })

  it("resolves the PDF (regenerating when needed) via ensureQuotePdfBuffer", async () => {
    const ensureQuotePdfBuffer = vi.fn().mockResolvedValue(Buffer.from("%PDF-regenerated"))
    const deps = makeDeps({ ensureQuotePdfBuffer })

    await deliverQuotePdf(
      { quoteId: QuoteId("quote-1"), channelId: "C-CLIENT", teamId: "T-CLIENT" },
      deps,
    )

    expect(ensureQuotePdfBuffer).toHaveBeenCalledWith(expect.objectContaining({ id: "quote-1" }))
  })
})
