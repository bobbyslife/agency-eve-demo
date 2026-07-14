import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@vercel/blob", () => ({
  put: vi.fn(),
  del: vi.fn(),
}))

vi.mock("../../../../src/env", () => ({
  env: { APIFY_TOKEN: "test-token", APIFY_QUOTE_PDF_ACTOR_ID: undefined },
}))

import { del, put } from "@vercel/blob"
import { renderHtmlToPdf } from "../../../../src/quote/pdf/render"

const BLOB_URL = "https://blob.example/quotes/html/quote-1-abc.html"

describe("renderHtmlToPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(put).mockResolvedValue({ url: BLOB_URL } as Awaited<ReturnType<typeof put>>)
    vi.mocked(del).mockResolvedValue(undefined as Awaited<ReturnType<typeof del>>)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("hosts the HTML, runs the actor, downloads the PDF, and cleans up", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { pdfUrl: "https://api.apify.com/v2/key-value-stores/s1/records/quote.pdf" },
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => new TextEncoder().encode("PDF-BYTES").buffer,
      })
    vi.stubGlobal("fetch", fetchMock)

    const pdf = await renderHtmlToPdf({ html: "<html>quote</html>", quoteId: "quote-1" })

    expect(pdf).toBeInstanceOf(Buffer)
    expect(pdf.toString()).toBe("PDF-BYTES")

    // HTML is hosted at an unguessable public blob path.
    expect(put).toHaveBeenCalledWith(
      expect.stringContaining("quotes/html/quote-1-"),
      "<html>quote</html>",
      expect.objectContaining({ access: "public" }),
    )

    // Actor run is invoked with the hosted URL and the token.
    const runCall = fetchMock.mock.calls[0]
    expect(runCall).toBeDefined()
    const runUrl = runCall?.[0] as string
    const runInit = runCall?.[1] as RequestInit
    expect(runUrl).toContain("/acts/tIcWXjaNli9oRrhiK/run-sync-get-dataset-items")
    expect(runUrl).toContain("token=test-token")
    expect(JSON.parse(runInit.body as string)).toEqual({
      startUrls: [{ url: BLOB_URL }],
    })

    // PDF is downloaded from the key-value store with the token.
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      "https://api.apify.com/v2/key-value-stores/s1/records/quote.pdf?token=test-token",
    )

    // Temporary HTML is cleaned up.
    expect(del).toHaveBeenCalledWith(BLOB_URL)
  })

  it("throws (and still cleans up) when the actor run fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, text: async () => "boom" })
    vi.stubGlobal("fetch", fetchMock)

    await expect(renderHtmlToPdf({ html: "<html/>", quoteId: "q" })).rejects.toThrow(
      /Apify PDF actor run failed \(500\)/,
    )
    expect(del).toHaveBeenCalledWith(BLOB_URL)
  })

  it("throws when the actor returns no pdfUrl", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => [{}] })
    vi.stubGlobal("fetch", fetchMock)

    await expect(renderHtmlToPdf({ html: "<html/>", quoteId: "q" })).rejects.toThrow(/no pdfUrl/)
  })
})
