/**
 * Lightweight external company research for the Onboarding Scan.
 *
 * Routes through the shared `ResearchSource` abstraction (src/research/sources),
 * so it uses whatever `RESEARCH_SOURCE` is configured: `stub` (default, no
 * findings), `web` (inline Claude web search), or `agent` (the research
 * subagent's bounded agentic loop in the eve sandbox). Findings are persisted as
 * Client Memory by the Onboarding Scan.
 */

import { createResearchSource, type ResearchSource } from "../research/sources"

export interface ResearchFinding {
  readonly summary: string
  readonly sourceUrl?: string | undefined
  readonly confidence: "high" | "medium" | "low"
}

export interface ResearchCompanyInput {
  readonly companyName: string
  readonly domain?: string | undefined
}

/** Topic label used for the onboarding company research pass. */
const ONBOARDING_TOPIC = "company-overview"

/**
 * Research a company by name and optional domain.
 *
 * Returns findings from the configured research source. In the default `stub`
 * source this is an empty list (onboarding proceeds on Slack metadata alone);
 * `web`/`agent` return real, source-cited findings.
 *
 * `source` is injectable for tests.
 */
export async function researchCompany(
  input: ResearchCompanyInput,
  source: ResearchSource = createResearchSource(),
): Promise<readonly ResearchFinding[]> {
  const query = input.domain ? `${input.companyName} (${input.domain})` : input.companyName

  const results = await source.search(query, ONBOARDING_TOPIC)

  return results.map((result) => ({
    summary: result.finding,
    // A cited URL is a stronger signal than an unsourced statement.
    confidence: result.url ? "high" : "medium",
    ...(result.url ? { sourceUrl: result.url } : {}),
  }))
}
