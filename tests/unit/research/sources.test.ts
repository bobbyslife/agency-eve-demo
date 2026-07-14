import type { generateText } from "ai"
import { describe, expect, it, vi } from "vitest"
import type { EveClient } from "../../../src/agents/eve/client"
import {
  createEveResearchSource,
  createStubResearchSource,
  createWebSearchSource,
  type WebSearchDeps,
} from "../../../src/research/sources"

type GenerateTextResult = Awaited<ReturnType<typeof generateText>>

function makeWebDeps(result: Partial<GenerateTextResult>): {
  deps: WebSearchDeps
  generate: ReturnType<typeof vi.fn>
} {
  const generate = vi.fn().mockResolvedValue(result as GenerateTextResult)
  return {
    deps: {
      model: "test-model" as unknown as WebSearchDeps["model"],
      generateText: generate as unknown as typeof generateText,
      maxSearches: 5,
    },
    generate,
  }
}

describe("createStubResearchSource", () => {
  it("returns no results", async () => {
    const source = createStubResearchSource()
    expect(await source.search("anything", "topic")).toEqual([])
  })
})

describe("createWebSearchSource", () => {
  it("maps structured findings to search results", async () => {
    const { deps, generate } = makeWebDeps({
      output: {
        findings: [
          {
            finding: "Flynet is a restaurant membership network.",
            url: "https://flynet.org",
            source: "Flynet Docs",
          },
          {
            finding: "It exposes an API to build on.",
            url: "https://docs.flynet.org/api",
            source: "",
          },
        ],
      },
      sources: [],
    })

    const results = await createWebSearchSource(deps).search("what is flynet", "Flynet")

    expect(generate).toHaveBeenCalledOnce()
    expect(results).toEqual([
      {
        topic: "Flynet",
        finding: "Flynet is a restaurant membership network.",
        url: "https://flynet.org",
        source: "Flynet Docs",
      },
      {
        // Blank source falls back to the URL host.
        topic: "Flynet",
        finding: "It exposes an API to build on.",
        url: "https://docs.flynet.org/api",
        source: "docs.flynet.org",
      },
    ])
  })

  it("drops findings missing a finding or url", async () => {
    const { deps } = makeWebDeps({
      output: {
        findings: [
          { finding: "  ", url: "https://x.com", source: "x" },
          { finding: "real", url: "  ", source: "y" },
          { finding: "kept", url: "https://ok.com", source: "ok" },
        ],
      },
      sources: [],
    })

    const results = await createWebSearchSource(deps).search("q", "t")
    expect(results).toEqual([{ topic: "t", finding: "kept", url: "https://ok.com", source: "ok" }])
  })

  it("falls back to URL sources when no structured findings are returned", async () => {
    const { deps } = makeWebDeps({
      output: { findings: [] },
      sources: [
        { sourceType: "url", id: "1", url: "https://a.com/post", title: "A Post" },
        { sourceType: "url", id: "2", url: "https://b.com" },
      ] as unknown as GenerateTextResult["sources"],
    })

    const results = await createWebSearchSource(deps).search("q", "Topic")
    expect(results).toEqual([
      { topic: "Topic", finding: "A Post", url: "https://a.com/post", source: "a.com" },
      { topic: "Topic", finding: "https://b.com", url: "https://b.com", source: "b.com" },
    ])
  })

  it("returns nothing when there are neither findings nor sources", async () => {
    const { deps } = makeWebDeps({ output: { findings: [] }, sources: [] })
    expect(await createWebSearchSource(deps).search("q", "t")).toEqual([])
  })
})

describe("createEveResearchSource", () => {
  it("sends topic + query to the subagent and tags findings with the topic", async () => {
    const invokeResearchTopic = vi
      .fn()
      .mockResolvedValue([
        { finding: "Competitor raised $10M.", url: "https://tc.com/a", source: "TechCrunch" },
      ])
    const client = { invokeResearchTopic } as unknown as Pick<EveClient, "invokeResearchTopic">

    const results = await createEveResearchSource(client).search("main competitors", "Competitors")

    expect(invokeResearchTopic).toHaveBeenCalledWith("Competitors", "main competitors")
    expect(results).toEqual([
      {
        topic: "Competitors",
        finding: "Competitor raised $10M.",
        url: "https://tc.com/a",
        source: "TechCrunch",
      },
    ])
  })

  it("drops findings without a usable finding or url", async () => {
    const invokeResearchTopic = vi.fn().mockResolvedValue([
      { finding: "  ", url: "https://x.com", source: "x" },
      { finding: "no url", source: "y" },
      { finding: "kept", url: "https://ok.com", source: "" },
    ])
    const client = { invokeResearchTopic } as unknown as Pick<EveClient, "invokeResearchTopic">

    const results = await createEveResearchSource(client).search("q", "T")
    // Blank source falls back to the URL host.
    expect(results).toEqual([
      { topic: "T", finding: "kept", url: "https://ok.com", source: "ok.com" },
    ])
  })
})
