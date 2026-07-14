/**
 * Quote drafting from a confirmed Brief and retrieved corpus records.
 *
 * Uses the Vercel AI SDK to compose scope, timeline, price, and assumptions.
 * The LLM is instructed to surface uncertainty when the Brief is lean or no
 * relevant Past Quote is available.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateObject, type LanguageModel } from "ai"
import { z } from "zod"
import { env } from "../env"
import { aiTelemetry } from "../observability/langfuse"
import type { Brief, QuoteTier, ResearchNote, Vendor, VendorId } from "../shared/types"
import type { CorpusRetrievalResult, RetrievedPastQuote, RetrievedService } from "./retrieve"

/**
 * Client-facing tier labels, highest (everything) → lowest, applied by position
 * so the labels stay stable regardless of what the model returns.
 */
export const TIER_NAMES = ["Comprehensive", "Standard", "Essential"] as const

/** The raw, pre-normalization tier shape the model returns (fields may be blank). */
interface RawTier {
  readonly summary: string
  readonly deliverables: readonly string[]
  readonly price: string
  readonly timeline: string
}

/**
 * Normalize the model's raw tiers into exactly {@link TIER_NAMES}.length named
 * tiers, ordered highest → lowest.
 *
 * Models occasionally append a blank placeholder tier or otherwise pad the
 * array (a real failure we hit in production). Rather than let that fail the
 * whole quote draft, the generateObject schema is deliberately lenient and the
 * real invariants live here: trim every field, drop any blank tier, keep the top
 * three (they arrive highest-first), then assert the survivors are complete.
 */
export function normalizeTiers(rawTiers: readonly RawTier[]): QuoteTier[] {
  const cleaned = rawTiers
    .map((tier) => ({
      summary: tier.summary.trim(),
      deliverables: tier.deliverables.map((d) => d.trim()).filter((d) => d.length > 0),
      price: tier.price.trim(),
      timeline: tier.timeline.trim(),
    }))
    .filter(
      (tier) => tier.summary.length > 0 || tier.price.length > 0 || tier.deliverables.length > 0,
    )
    .slice(0, TIER_NAMES.length)

  if (cleaned.length !== TIER_NAMES.length) {
    throw new Error(
      `Quote draft produced ${cleaned.length} usable pricing tier(s); expected ${TIER_NAMES.length}.`,
    )
  }
  for (const [i, tier] of cleaned.entries()) {
    if (
      tier.summary.length === 0 ||
      tier.price.length === 0 ||
      tier.timeline.length === 0 ||
      tier.deliverables.length === 0
    ) {
      throw new Error(`Quote draft tier ${i + 1} (${TIER_NAMES[i]}) is missing required fields.`)
    }
  }
  return cleaned.map((tier, i) => ({
    name: TIER_NAMES[i] ?? `Option ${i + 1}`,
    summary: tier.summary,
    deliverables: tier.deliverables,
    price: tier.price,
    timeline: tier.timeline,
  }))
}

export interface QuoteDraft {
  readonly vendorId: VendorId
  readonly scope: string
  readonly timeline: string
  readonly price: string
  /** Three client-facing pricing options (highest → lowest) for the Quote PDF. */
  readonly tiers: readonly QuoteTier[]
  readonly assumptions: readonly string[]
  readonly uncertainty: readonly string[]
}

export interface DraftQuoteInput {
  readonly vendor: Vendor
  readonly brief: Brief
  readonly corpus: CorpusRetrievalResult
  /**
   * External Research Notes gathered during intake. Unverified context, kept
   * separate from the client-confirmed Brief; used only to sharpen scope, price,
   * timeline, and risk. Optional.
   */
  readonly researchNotes?: readonly ResearchNote[]
  readonly instructions?: string
}

export interface QuoteDrafter {
  readonly draft: (input: DraftQuoteInput) => Promise<QuoteDraft>
}

/**
 * Coerce whatever the model emits for a "list of short lines" field into a clean
 * string array. Models routinely return a single string (or omit the field
 * entirely) where the schema asks for an array — a real failure we hit in
 * production (`assumptions` came back as a string, `uncertainty` was missing),
 * which failed the ENTIRE object and crashed the quote handoff. We accept any
 * shape, split a lone string on newlines, strip bullet prefixes, and drop blanks.
 */
export function toStringList(value: unknown): string[] {
  if (value == null) return []
  const items = Array.isArray(value) ? value : [value]
  return items
    .flatMap((item) => (typeof item === "string" ? item.split(/\r?\n/) : [String(item)]))
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter((line) => line.length > 0)
}

/** Coerce a scalar the model may return as a number/null into a trimmed string. */
function toScalarString(value: unknown): string {
  if (value == null) return ""
  return String(value).trim()
}

// Field-level constraints are intentionally lenient here. Models routinely
// return the wrong JSON shape (a string where an array is expected, a number for
// a price, a missing optional field, or an appended blank tier), and a strict
// schema would fail the ENTIRE object, crashing the whole handoff. We accept
// whatever comes back, coerce it into the expected shape, and re-assert the real
// invariants in code after generation (see `normalizeTiers` and `draft` below).
// This keeps quality without the brittleness.
const stringListSchema = (description: string) =>
  z.preprocess(toStringList, z.array(z.string())).describe(description)

const scalarStringSchema = (description: string) =>
  z.preprocess(toScalarString, z.string()).describe(description)

const tierSchema = z.object({
  summary: scalarStringSchema("One-line description of what this tier delivers."),
  deliverables: stringListSchema(
    "The concrete client-facing work included at this tier — no caveats.",
  ),
  price: scalarStringSchema("Price or range for this tier, e.g. '$3,500'."),
  timeline: scalarStringSchema("Estimated timeline for this tier, e.g. '2 weeks'."),
})

const quoteDraftSchema = z.object({
  scope: scalarStringSchema(
    "A concrete scope summary for Propaganda review. Keep it tight — a short paragraph or a few bullet lines, not an essay.",
  ),
  timeline: scalarStringSchema("Estimated timeline, e.g. '2–3 weeks'."),
  price: scalarStringSchema("Estimated price or range, e.g. '$15k–$25k'."),
  tiers: z
    .preprocess((v) => (Array.isArray(v) ? v : v == null ? [] : [v]), z.array(tierSchema))
    .describe(
      "Exactly three client-facing pricing options, ordered highest/most-complete first and lowest/leanest last. Do NOT add placeholder or empty tiers. Client-safe: work and price only, never assumptions or uncertainty.",
    ),
  assumptions: stringListSchema(
    "Conditions the estimate depends on. Each a single short line; aim for ~3–5 items.",
  ),
  uncertainty: stringListSchema(
    "Specific gaps or risks that Propaganda should review. Each a single short line; only the ones that matter.",
  ),
})

function buildPrompt(input: DraftQuoteInput): string {
  const { brief, corpus, instructions } = input

  const researchNotes = input.researchNotes ?? []
  const researchText = researchNotes.length
    ? researchNotes
        .map((n, i) => `${i + 1}. [${n.confidence}] ${n.finding}${n.url ? ` (${n.url})` : ""}`)
        .join("\n")
    : "No external research."

  const briefText = [
    brief.goal ? `Goal: ${brief.goal}` : "",
    brief.serviceCategory ? `Service category: ${brief.serviceCategory}` : "",
    brief.deliverables ? `Deliverables: ${brief.deliverables}` : "",
    brief.deadline ? `Deadline: ${brief.deadline}` : "",
    brief.budgetSignal ? `Budget signal: ${brief.budgetSignal}` : "",
    brief.references?.length ? `References: ${brief.references.join(", ")}` : "",
    brief.constraints?.length ? `Constraints: ${brief.constraints.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n")

  const servicesText = corpus.services.length
    ? corpus.services
        .map(
          (s, i) =>
            `${i + 1}. ${s.name}\n${s.description}\nDeliverables: ${s.typicalDeliverables.join(", ")}\nPrice signal: ${s.priceSignal ?? "n/a"}\nTimeline signal: ${s.timelineSignal ?? "n/a"}`,
        )
        .join("\n\n")
    : "No relevant Services found."

  const pastQuotesText = corpus.pastQuotes.length
    ? corpus.pastQuotes
        .map(
          (q, i) =>
            `${i + 1}. ${q.scopeSummary}\nPrice: ${q.finalPrice}\nTimeline: ${q.timeline}\nTags: ${q.tags.join(", ")}`,
        )
        .join("\n\n")
    : "No relevant Past Quotes found."

  const leanBrief =
    !brief.serviceCategory || !brief.deliverables || !brief.deadline || !brief.budgetSignal

  const concreteBudget = hasConcreteBudget(brief)

  return `You are Propaganda, a New York City–based creative and product agency. Draft Propaganda's own internal Quote to deliver this project — the price is what Propaganda would charge to do the work itself. This is an internal draft for a Propaganda Admin to review and approve; the client never sees it directly.

Brief:
${briefText || "(lean brief)"}

Relevant Services:
${servicesText}

Relevant Past Quotes:
${pastQuotesText}

External Research (unverified — NOT client-confirmed; use only to sharpen scope, price, timeline, or risk, never as a client commitment):
${researchText}
${instructions ? `\nAdmin edit instructions:\n${instructions}\n` : ""}
Instructions:
- Draft a concise scope, a realistic timeline, and the price or range Propaganda would charge to deliver this itself.
- Pricing anchor:
${
  concreteBudget
    ? `  - The client stated a CONCRETE BUDGET: "${brief.budgetSignal}". This budget is the anchor for the whole quote. Every tier's price MUST respect it — the most complete tier sits AT or NEAR the top of the client's budget, and the tiers step DOWN from there. Do NOT propose any tier priced above the client's stated budget, and do NOT fall back to standard NYC market rates that ignore it. Instead, scope each tier's deliverables to what Propaganda can realistically deliver for that money. If the budget is genuinely too low for the outcome the client wants, still keep every tier within/near the stated budget and record the scope-vs-budget tension ONLY in the internal uncertainty field (the client never sees it) — never resolve it by pricing above budget.`
    : `  - No concrete budget was given. Price at New York City agency market rates for a small senior team. Ground the number in the Services and Past Quotes above when they apply; when the corpus is thin, use realistic NYC rates for this kind of work and mark the price as a preliminary range with uncertainty. If the client explicitly asked Propaganda to propose a range, giving that concrete range IS the deliverable.`
}
- Produce exactly three client-facing pricing tiers, ordered highest to lowest, following these tier rules:
  1. The most complete "everything included" option. Anchor its price to the overall price above — this is the top of the range${concreteBudget ? ", which must stay at or near the client's stated budget" : ""}.
  2. A balanced middle option that drops the nice-to-haves but still delivers the core outcome at a lower price.
  3. A lean, essential option that delivers the minimum viable version at the lowest price.
  Prices must step DOWN from tier 1 to tier 3. Each tier carries only a summary, its deliverables, a price, and a timeline.
- The tiers are CLIENT-FACING: never put assumptions, caveats, open questions, or uncertainty inside any tier. Those belong only in the separate assumptions/uncertainty fields below, which the client never sees.
- List the assumptions the estimate depends on.
- List uncertainty items if the Brief is missing key details or if no relevant Past Quote exists.
${leanBrief ? "- The Brief is lean: include uncertainty about the missing fields." : ""}
${corpus.pastQuotes.length === 0 ? "- No matching Past Quote was found: include uncertainty about pricing confidence." : ""}
${instructions ? "- Apply the admin edit instructions above while keeping the estimate grounded in the corpus." : ""}
- Do not invent client commitments; this is an internal draft for admin review.
- Be concise: this draft is posted to a Slack review message with a hard length cap. Keep the scope to a short paragraph or a few bullet lines, and write each assumption and uncertainty item as a single short line. Favor clarity over completeness — an admin reviews and expands it.`
}

function isLeanBrief(brief: Brief): boolean {
  return !brief.serviceCategory || !brief.deliverables || !brief.deadline || !brief.budgetSignal
}

/**
 * True when the client stated a concrete budget figure (e.g. "$500", "$5k–$10k")
 * rather than leaving it open ("you propose", "flexible", or nothing). A concrete
 * budget must anchor the tier pricing so we never quote far above what the client
 * said they can spend; the signal is a free-text field, so we treat any digit as
 * a stated figure.
 */
function hasConcreteBudget(brief: Brief): boolean {
  return !!brief.budgetSignal && /\d/.test(brief.budgetSignal)
}

function defaultModel(): LanguageModel {
  const modelId = env.QUOTE_MODEL ?? "claude-opus-4-8"
  return anthropic(modelId) as unknown as LanguageModel
}

/**
 * Default Quote drafter using the Vercel AI SDK.
 */
export function createDefaultDrafter(): QuoteDrafter {
  return {
    async draft(input: DraftQuoteInput): Promise<QuoteDraft> {
      const { object } = await generateObject({
        model: defaultModel(),
        schema: quoteDraftSchema,
        prompt: buildPrompt(input),
        telemetry: aiTelemetry("quote-draft"),
      })

      const uncertainty: string[] = [...object.uncertainty]
      if (isLeanBrief(input.brief) && !uncertainty.some((u) => u.toLowerCase().includes("brief"))) {
        uncertainty.push("Brief is missing key details; scope and price are preliminary.")
      }
      if (
        input.corpus.pastQuotes.length === 0 &&
        !uncertainty.some((u) => u.toLowerCase().includes("past quote"))
      ) {
        uncertainty.push("No matching Past Quote found; pricing confidence is lower.")
      }

      const tiers = normalizeTiers(object.tiers)

      return {
        vendorId: input.vendor.id,
        scope: object.scope,
        timeline: object.timeline,
        price: object.price,
        tiers,
        assumptions: object.assumptions,
        uncertainty,
      }
    },
  }
}

/**
 * Draft a Quote from a Brief and retrieved corpus.
 *
 * Production code uses the default AI SDK drafter; tests can inject a fake
 * drafter to avoid LLM calls.
 */
export async function draftQuote(
  input: DraftQuoteInput,
  drafter: QuoteDrafter = createDefaultDrafter(),
): Promise<QuoteDraft> {
  return drafter.draft(input)
}

export { buildPrompt, quoteDraftSchema }
export type { RetrievedService, RetrievedPastQuote }
