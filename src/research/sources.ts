/**
 * External research source abstraction.
 *
 * The Research Runner depends on this interface, not a concrete provider. Tests
 * inject a stub implementation; production selects a provider via `RESEARCH_SOURCE`.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateText, type LanguageModel, Output, stepCountIs, type ToolSet } from "ai"
import { z } from "zod"
import { createEveClient, type EveClient } from "../agents/eve/client"
import { env } from "../env"
import { aiTelemetry } from "../observability/langfuse"

export interface SearchResult {
  readonly topic: string
  readonly finding: string
  readonly url: string
  readonly source: string
}

export interface ResearchSource {
  readonly search: (query: string, topic: string) => Promise<readonly SearchResult[]>
}

/**
 * Stub source that returns no results.
 *
 * Useful in tests and as a safe default when no external provider is configured.
 */
export function createStubResearchSource(): ResearchSource {
  return {
    async search(): Promise<readonly SearchResult[]> {
      return []
    },
  }
}

/**
 * Create a research source from environment configuration.
 *
 * - `RESEARCH_SOURCE=stub` (default): returns empty results.
 * - `RESEARCH_SOURCE=web`: runs Claude's web search server tool inline. Reuses
 *   `ANTHROPIC_API_KEY`; the model is configurable via `RESEARCH_MODEL`
 *   (defaults to `claude-opus-4-8`).
 * - `RESEARCH_SOURCE=agent`: runs the research subagent's bounded agentic loop
 *   in the eve sandbox (web_search + web_fetch) and returns its findings.
 */
export function createResearchSource(): ResearchSource {
  const kind = env.RESEARCH_SOURCE ?? "stub"

  if (kind === "web") {
    return createWebSearchSource()
  }

  if (kind === "agent") {
    return createEveResearchSource()
  }

  return createStubResearchSource()
}

/**
 * Research source backed by the eve research subagent.
 *
 * Each `search` delegates one topic to the subagent, which runs a multi-step
 * web-research loop in its sandbox and returns source-cited findings. The
 * subagent never sees the Request id; the caller (`runResearchPass`) scores and
 * persists the results server-side. `client` is injectable for tests.
 */
export function createEveResearchSource(
  client: Pick<EveClient, "invokeResearchTopic"> = createEveClient(),
): ResearchSource {
  return {
    async search(query: string, topic: string): Promise<readonly SearchResult[]> {
      const findings = await client.invokeResearchTopic(topic, query)
      return findings
        .filter((f) => f.finding.trim() && f.url?.trim())
        .map((f) => ({
          topic,
          finding: f.finding,
          url: f.url as string,
          source: f.source.trim() || hostOf(f.url as string),
        }))
    },
  }
}

const webFindingsSchema = z.object({
  findings: z
    .array(
      z.object({
        finding: z
          .string()
          .min(1)
          .describe("One concise, factual statement learned from the web, in plain language."),
        url: z.string().describe("The source URL this finding came from."),
        source: z
          .string()
          .describe("Short source name or publication for the finding (e.g. the site or org)."),
      }),
    )
    .describe("The most relevant, quote-shaping findings for the topic. Empty if nothing useful."),
})

export interface WebSearchDeps {
  readonly model: LanguageModel
  readonly generateText: typeof generateText
  /** Maximum web searches Claude may run per topic. */
  readonly maxSearches: number
}

function defaultWebSearchDeps(): WebSearchDeps {
  return {
    model: anthropic(env.RESEARCH_MODEL ?? "claude-opus-4-8") as unknown as LanguageModel,
    generateText,
    maxSearches: 5,
  }
}

function buildPrompt(query: string, topic: string): string {
  return [
    `Research the following for an internal agency quote: ${query}`,
    `Topic label: ${topic}.`,
    "Use the web search tool to find current, source-backed facts. Prefer primary sources and recent pages.",
    "Return only findings that would change scope, price, timeline, or delivery risk. Each finding must cite the URL it came from.",
    "If nothing useful is found, return an empty findings array. Do not invent facts or URLs.",
  ].join(" ")
}

/**
 * Web research source backed by Claude's web search server tool.
 *
 * The model runs the search server-side and returns structured, source-cited
 * findings. Exported deps make it unit-testable without a live model call.
 */
export function createWebSearchSource(
  deps: WebSearchDeps = defaultWebSearchDeps(),
): ResearchSource {
  return {
    async search(query: string, topic: string): Promise<readonly SearchResult[]> {
      const result = await deps.generateText({
        model: deps.model,
        tools: {
          web_search: anthropic.tools.webSearch_20250305({ maxUses: deps.maxSearches }),
        } as ToolSet,
        stopWhen: stepCountIs(deps.maxSearches + 2),
        output: Output.object({ schema: webFindingsSchema }),
        prompt: buildPrompt(query, topic),
        telemetry: aiTelemetry("research-web-search"),
      })

      const findings = result.output?.findings ?? []
      if (findings.length > 0) {
        return findings
          .filter((f) => f.finding.trim() && f.url.trim())
          .map((f) => ({
            topic,
            finding: f.finding,
            url: f.url,
            source: f.source.trim() || hostOf(f.url),
          }))
      }

      // Fallback: if the model returned no structured findings, surface the URL
      // sources the SDK collected from the web search tool so the pass isn't empty.
      return collectUrlSources(result.sources).map((s) => ({
        topic,
        finding: s.title ?? s.url,
        url: s.url,
        source: hostOf(s.url),
      }))
    },
  }
}

function collectUrlSources(
  sources: Awaited<ReturnType<typeof generateText>>["sources"],
): ReadonlyArray<{ url: string; title?: string }> {
  const result: { url: string; title?: string }[] = []
  for (const source of sources) {
    const candidate = source as { url?: unknown; title?: unknown }
    if (typeof candidate.url === "string" && candidate.url.length > 0) {
      result.push({
        url: candidate.url,
        ...(typeof candidate.title === "string" ? { title: candidate.title } : {}),
      })
    }
  }
  return result
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return "web"
  }
}
