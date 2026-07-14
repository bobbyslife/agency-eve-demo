/**
 * Confidence scoring for research findings.
 *
 * Scoring is intentionally simple and deterministic. It does not use an LLM;
 * it ranks a finding based on source authority and specificity so that the
 * Intake Agent can decide which notes are worth surfacing in follow-up questions.
 */

export type ConfidenceLevel = "high" | "medium" | "low"

export interface ScoredFinding {
  readonly topic: string
  readonly finding: string
  readonly url: string
  readonly source: string
  readonly confidence: ConfidenceLevel
  readonly reason: string
}

const AUTHORITATIVE_DOMAINS = new Set([
  "github.com",
  "docs.github.com",
  "developer.mozilla.org",
  "vercel.com",
  "nextjs.org",
  "react.dev",
  "tailwindcss.com",
  "stripe.com",
  "linear.app",
  "notion.so",
  "figma.com",
  "slack.dev",
])

function extractHostname(url: string): string | undefined {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return undefined
  }
}

function isAuthoritative(url: string): boolean {
  const hostname = extractHostname(url)
  if (!hostname) return false
  return AUTHORITATIVE_DOMAINS.has(hostname) || hostname.startsWith("docs.")
}

function specificityScore(finding: string): number {
  const normalized = finding.trim()
  const wordCount = normalized.split(/\s+/).length
  const hasMetrics = /\d/.test(normalized)
  const hasEntities = /\b(USD|\$|€|£|GBP|EUR|v?\d+\.\d+|API|SDK|CLI|URL|HTTP|JSON|SQL)\b/i.test(
    normalized,
  )
  let score = 0
  if (wordCount >= 15) score += 1
  if (hasMetrics) score += 1
  if (hasEntities) score += 1
  return score
}

/**
 * Score a single raw search result.
 *
 * - High: authoritative source and specific finding (2–3 specificity points).
 * - Medium: authoritative source but vague finding, or reputable source with
 *   specific finding.
 * - Low: unknown source and vague finding.
 */
export function scoreFinding(result: {
  readonly topic: string
  readonly finding: string
  readonly url: string
  readonly source: string
}): ScoredFinding {
  const authoritative = isAuthoritative(result.url)
  const specificity = specificityScore(result.finding)

  if (authoritative && specificity >= 2) {
    return {
      ...result,
      confidence: "high",
      reason: "Authoritative source with specific details",
    }
  }

  if (authoritative || specificity >= 2) {
    return {
      ...result,
      confidence: "medium",
      reason: authoritative
        ? "Authoritative source but limited specificity"
        : "Specific details from a non-authoritative source",
    }
  }

  return {
    ...result,
    confidence: "low",
    reason: "Limited source authority and specificity",
  }
}
