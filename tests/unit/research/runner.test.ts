import { describe, expect, it } from "vitest"
import {
  type ResearchPassDeps,
  type ResearchTopic,
  runResearchPass,
} from "../../../src/research/runner"
import { createStubResearchSource } from "../../../src/research/sources"
import { RequestId, type ResearchNote } from "../../../src/shared/types"

function makeDeps(overrides: Partial<ResearchPassDeps> = {}): {
  deps: ResearchPassDeps
  saved: ResearchNote[]
  auditCalls: unknown[]
} {
  const saved: ResearchNote[] = []
  const auditCalls: unknown[] = []

  return {
    deps: {
      source: overrides.source ?? createStubResearchSource(),
      async saveNotes(_requestId, notes) {
        const now = new Date()
        const stored = notes.map((note, index) => ({
          ...note,
          id: `note-${index}`,
          createdAt: now,
        }))
        saved.push(...stored)
        return stored
      },
      async audit(actor, action, targetType, targetId, metadata) {
        auditCalls.push({ actor, action, targetType, targetId, metadata })
      },
      ...overrides,
    },
    saved,
    auditCalls,
  }
}

describe("runResearchPass", () => {
  it("requires at least one topic", async () => {
    const { deps, saved, auditCalls } = makeDeps()

    await expect(runResearchPass(RequestId("req-1"), [], deps)).rejects.toThrow(
      /At least one research topic is required/,
    )
    expect(saved).toHaveLength(0)
    expect(auditCalls).toHaveLength(0)
  })

  it("rejects topics with empty names or queries", async () => {
    const { deps, saved, auditCalls } = makeDeps()

    const topics: ResearchTopic[] = [{ topic: "", query: "something" }]
    await expect(runResearchPass(RequestId("req-1"), topics, deps)).rejects.toThrow(
      /Each topic must have a non-empty topic name and query/,
    )
    expect(saved).toHaveLength(0)
    expect(auditCalls).toHaveLength(0)
  })

  it("returns no findings when the stub source returns nothing", async () => {
    const { deps, saved, auditCalls } = makeDeps()

    const topics: ResearchTopic[] = [{ topic: " unfamiliar tool", query: "what is X" }]
    const result = await runResearchPass(RequestId("req-1"), topics, deps)

    expect(result).toEqual([])
    expect(saved).toHaveLength(0)
    expect(auditCalls).toHaveLength(1)
    expect(auditCalls[0]).toMatchObject({
      actor: "system:research",
      action: "research.pass.completed",
      targetType: "request",
      targetId: "req-1",
      metadata: { topicCount: 1, findingCount: 0, topics: [" unfamiliar tool"] },
    })
  })

  it("stores sourced findings with URL, timestamp, and confidence", async () => {
    const source = {
      async search(query: string, topic: string) {
        return [
          {
            topic,
            finding: `${query}: Vercel is a cloud platform for static and serverless deployment with built-in CI/CD, supporting Next.js, React, and API routes at the edge.`,
            url: "https://vercel.com/docs",
            source: "vercel-docs",
          },
        ]
      },
    }

    const { deps, saved } = makeDeps({ source })

    const topics: ResearchTopic[] = [{ topic: "hosting", query: "Vercel platform" }]
    const result = await runResearchPass(RequestId("req-2"), topics, deps)

    expect(result).toHaveLength(1)
    expect(saved).toHaveLength(1)
    const note = result[0]
    if (!note) {
      throw new Error("Expected a research note")
    }
    expect(note.requestId).toBe("req-2")
    expect(note.topic).toBe("hosting")
    expect(note.finding).toContain("Vercel")
    expect(note.url).toBe("https://vercel.com/docs")
    expect(note.confidence).toBe("high")
    expect(note.createdAt).toBeInstanceOf(Date)
  })

  it("runs one search per bounded topic", async () => {
    const searches: string[] = []
    const source = {
      async search(query: string, topic: string) {
        searches.push(`${topic}:${query}`)
        return []
      },
    }

    const { deps } = makeDeps({ source })

    const topics: ResearchTopic[] = [
      { topic: "A", query: "query A" },
      { topic: "B", query: "query B" },
    ]
    await runResearchPass(RequestId("req-3"), topics, deps)

    expect(searches).toEqual(["A:query A", "B:query B"])
  })
})
