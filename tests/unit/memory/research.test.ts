import { describe, expect, it, vi } from "vitest"
import { researchCompany } from "../../../src/memory/research"
import type { ResearchSource, SearchResult } from "../../../src/research/sources"

function sourceReturning(results: readonly SearchResult[]): {
  source: ResearchSource
  search: ReturnType<typeof vi.fn>
} {
  const search = vi.fn().mockResolvedValue(results)
  return { source: { search }, search }
}

describe("researchCompany", () => {
  it("includes the domain in the query when present", async () => {
    const { source, search } = sourceReturning([])
    await researchCompany({ companyName: "Acme", domain: "acme.com" }, source)
    expect(search).toHaveBeenCalledWith("Acme (acme.com)", "company-overview")
  })

  it("queries by name alone when no domain is given", async () => {
    const { source, search } = sourceReturning([])
    await researchCompany({ companyName: "Acme" }, source)
    expect(search).toHaveBeenCalledWith("Acme", "company-overview")
  })

  it("maps cited findings to high-confidence findings with a source url", async () => {
    const { source } = sourceReturning([
      {
        topic: "company-overview",
        finding: "Acme makes rockets.",
        url: "https://acme.com",
        source: "Acme",
      },
    ])
    const findings = await researchCompany({ companyName: "Acme" }, source)
    expect(findings).toEqual([
      { summary: "Acme makes rockets.", confidence: "high", sourceUrl: "https://acme.com" },
    ])
  })

  it("returns an empty list when the source finds nothing (stub mode)", async () => {
    const { source } = sourceReturning([])
    expect(await researchCompany({ companyName: "Acme" }, source)).toEqual([])
  })
})
