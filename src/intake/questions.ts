/**
 * Intake question generation and Brief summarisation.
 *
 * This module owns the LLM calls that decide what to ask next and how to
 * summarise a complete Brief. Production code supplies a Vercel AI SDK model;
 * tests inject a fake implementation of the `IntakeLlm` interface.
 */

import { generateObject, type LanguageModel, zodSchema } from "ai"
import { z } from "zod"
import { aiTelemetry } from "../observability/langfuse"
import type { IntakeContext } from "./context"
import { questionSystemPrompt, summarySystemPrompt } from "./prompts"

/** The persona mode for intake question generation. */
export type IntakeMode = "client" | "internal"

/** The lean set of fields that make a Brief complete enough for quoting. */
export const LEAN_INTAKE_FIELDS = [
  "goal",
  "serviceCategory",
  "deliverables",
  "deadline",
  "budgetSignal",
] as const

export type LeanIntakeField = (typeof LEAN_INTAKE_FIELDS)[number]

/** A partially collected Brief used while intake is still in progress. */
export interface PartialBrief {
  readonly goal?: string | undefined
  readonly serviceCategory?: string | undefined
  readonly deliverables?: string | undefined
  readonly deadline?: string | undefined
  readonly budgetSignal?: string | undefined
  readonly references?: readonly string[] | undefined
  readonly constraints?: readonly string[] | undefined
  /**
   * Lean fields the client has explicitly handed back rather than answered —
   * TBD, confidential, or "you decide / you propose". A deferred field counts
   * as resolved by {@link unresolvedFields}: the completeness gate stops asking
   * for it. This is what keeps an open budget ("you scope the range") from
   * looping as a missing number.
   */
  readonly deferredFields?: readonly LeanIntakeField[] | undefined
}

export interface ResearchTopic {
  readonly topic: string
  readonly query: string
}

/** Output of the question-generation step. */
export interface QuestionResult {
  readonly missingFields: readonly LeanIntakeField[]
  readonly question: string
  readonly updatedBrief: PartialBrief
  readonly researchTopics: readonly ResearchTopic[]
  /** Lean fields the client deferred this turn (also folded into `updatedBrief`). */
  readonly deferredFields?: readonly LeanIntakeField[]
}

/** Output of the Brief summarisation step. */
export interface SummaryResult {
  readonly brief: PartialBrief
  readonly summary: string
  /**
   * Whether the client has approved the playback and the conversation should
   * close. The summary LLM owns this decision (see {@link summarySystemPrompt});
   * the orchestrator saves the Brief and stops the intake loop when it is true.
   */
  readonly confirmed: boolean
  /**
   * Whether the client has disowned the pending recap — the details aren't
   * theirs, they asked to start over, or they're describing a different
   * project. When true the orchestrator discards the stored draft and restarts
   * collection from the current message, so a dead draft can never resurface
   * in a later recap (see {@link summarySystemPrompt} MOVE 3).
   */
  readonly restart: boolean
}

/** Port for the LLM-backed intake reasoning. */
export interface IntakeLlm {
  readonly generateQuestion: (
    context: IntakeContext,
    partialBrief: PartialBrief,
  ) => Promise<QuestionResult>

  readonly generateSummary: (
    context: IntakeContext,
    partialBrief: PartialBrief,
  ) => Promise<SummaryResult>
}

const summarySchema = z.object({
  brief: z.object({
    goal: z.string().optional(),
    serviceCategory: z.string().optional(),
    deliverables: z.string().optional(),
    deadline: z.string().optional(),
    budgetSignal: z.string().optional(),
    references: z.array(z.string()).optional(),
    constraints: z.array(z.string()).optional(),
  }),
  summary: z.string().min(1),
  confirmed: z
    .boolean()
    .describe(
      "True only when the client has clearly approved the playback with no pending change, so the conversation should close. False for a first/again playback, a status question, or any approval that also contains a change.",
    ),
  restart: z
    .boolean()
    .describe(
      "True when the client disowns the recap or abandons the drafted project — they say the details aren't theirs or aren't right at all, ask where you got them, ask to start over/reset, or pivot to a clearly different project. The stored draft is discarded and intake starts fresh from their latest message. False for a normal tweak that keeps the same project.",
    ),
})

const questionSchema = z.object({
  missingFields: z.array(z.enum(LEAN_INTAKE_FIELDS)),
  question: z.string().min(1),
  updatedBrief: summarySchema.shape.brief,
  deferredFields: z
    .array(z.enum(LEAN_INTAKE_FIELDS))
    .default([])
    .describe(
      "Lean fields the client explicitly deferred — TBD, confidential, or asked you to decide/propose. A deferred field is RESOLVED; do not keep asking for it. Most importantly: include 'budgetSignal' here whenever the client hands the budget back to you, including future-tense phrasings like 'get back with a range', 'come back with a range', 'scope it and get back with a budget range', 'you propose a range', or 'no budget in mind' — these resolve the budget as open, they are NOT a request for you to ask again.",
    ),
  researchTopics: z
    .array(
      z.object({
        topic: z.string().min(1),
        query: z.string().min(1),
      }),
    )
    .default([]),
})

/**
 * Return the lean intake fields that have no value yet.
 *
 * A field counts as present when it has a non-empty string value. This is the
 * raw "is there a value" check; it does NOT account for deferral. The
 * completeness gate should use {@link unresolvedFields} instead.
 */
export function missingFields(partialBrief: PartialBrief): readonly LeanIntakeField[] {
  const checks: Record<LeanIntakeField, boolean> = {
    goal: present(partialBrief.goal),
    serviceCategory: present(partialBrief.serviceCategory),
    deliverables: present(partialBrief.deliverables),
    deadline: present(partialBrief.deadline),
    budgetSignal: present(partialBrief.budgetSignal),
  }

  return LEAN_INTAKE_FIELDS.filter((field) => !checks[field])
}

/**
 * Return the lean fields that are neither answered nor deferred — the fields
 * intake still has to resolve before it can play the Brief back.
 *
 * This is the completeness gate. A field is "resolved" when it has a value OR
 * the client explicitly handed it back (deferral). Deferral is resolution, so
 * an open budget ("you scope the range"), a confidential detail, or a "you
 * decide" no longer keeps the question loop running.
 */
export function unresolvedFields(partialBrief: PartialBrief): readonly LeanIntakeField[] {
  const deferred = new Set(partialBrief.deferredFields ?? [])
  return missingFields(partialBrief).filter((field) => !deferred.has(field))
}

/**
 * Fill deferred-but-empty lean fields with a readable marker so the saved Brief
 * is honest about what the client handed back, rather than recording a blank.
 * Used at confirm time, just before persistence.
 */
export function materializeDeferrals(partialBrief: PartialBrief): PartialBrief {
  const deferred = new Set(partialBrief.deferredFields ?? [])
  if (deferred.size === 0) {
    return partialBrief
  }

  const fill = (field: LeanIntakeField, current: string | undefined, marker: string) =>
    present(current) || !deferred.has(field) ? current : marker

  return {
    ...partialBrief,
    goal: fill("goal", partialBrief.goal, DEFERRAL_MARKER),
    serviceCategory: fill("serviceCategory", partialBrief.serviceCategory, DEFERRAL_MARKER),
    deliverables: fill("deliverables", partialBrief.deliverables, DEFERRAL_MARKER),
    deadline: fill("deadline", partialBrief.deadline, DEFERRAL_MARKER),
    budgetSignal: fill("budgetSignal", partialBrief.budgetSignal, OPEN_BUDGET_MARKER),
  }
}

const OPEN_BUDGET_MARKER = "Open — client asked Propaganda to scope and propose a range."
const DEFERRAL_MARKER = "Deferred by client — for Propaganda to propose."

function present(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0
}

/**
 * Convert literal escape sequences the model sometimes emits as text — the two
 * characters `\n` instead of an actual newline — into real characters before the
 * text is posted to Slack. Despite prompt instructions, models intermittently
 * write the literal escape, which shows up to the client as a visible `\n`. The
 * `\r\n` case is handled first so it collapses to a single newline, not two.
 */
export function normalizeClientText(text: string): string {
  return text
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\\t/g, "\t")
}

/**
 * Create a production Intake LLM client backed by the Vercel AI SDK.
 *
 * The model is configurable by the caller; handlers pass the configured Agency
 * model, and tests pass a fake `IntakeLlm` instead.
 */
export function createIntakeLlm(model: LanguageModel, mode: IntakeMode = "client"): IntakeLlm {
  return {
    async generateQuestion(
      context: IntakeContext,
      partialBrief: PartialBrief,
    ): Promise<QuestionResult> {
      const result = await generateObject({
        model,
        schema: zodSchema(questionSchema),
        system: questionSystemPrompt(mode),
        prompt: questionUserPrompt(context, partialBrief),
        telemetry: aiTelemetry("intake-question"),
      })

      const deferredFields = result.object.deferredFields
      return {
        missingFields: result.object.missingFields,
        question: normalizeClientText(result.object.question),
        // Fold deferral onto the brief so it threads through merge, persistence,
        // and the completeness gate alongside the field values.
        updatedBrief: {
          ...zodBriefToPartialBrief(result.object.updatedBrief),
          ...(deferredFields.length > 0 ? { deferredFields } : {}),
        },
        researchTopics: result.object.researchTopics,
        deferredFields,
      }
    },

    async generateSummary(
      context: IntakeContext,
      partialBrief: PartialBrief,
    ): Promise<SummaryResult> {
      const result = await generateObject({
        model,
        schema: zodSchema(summarySchema),
        system: summarySystemPrompt(mode),
        prompt: summaryUserPrompt(context, partialBrief),
        telemetry: aiTelemetry("intake-summary"),
      })

      return {
        brief: zodBriefToPartialBrief(result.object.brief),
        summary: normalizeClientText(result.object.summary),
        confirmed: result.object.confirmed,
        restart: result.object.restart,
      }
    },
  }
}

function questionUserPrompt(context: IntakeContext, partialBrief: PartialBrief): string {
  return [
    renderContext(context),
    "Partial Brief so far:",
    renderPartialBrief(partialBrief),
    "Decide the next question.",
  ].join("\n\n")
}

function summaryUserPrompt(context: IntakeContext, partialBrief: PartialBrief): string {
  return [
    renderContext(context),
    "Collected Brief:",
    renderPartialBrief(partialBrief),
    "Read the client's most recent message above. If they have approved the recap, close it out and set `confirmed` to true. Otherwise play the project back (folding in any change they asked for) and set `confirmed` to false.",
  ].join("\n\n")
}

function renderContext(context: IntakeContext): string {
  const thread = context.threadMessages
    .map((m) => `- ${m.isBot ? "Agency" : m.userId}: ${m.text}`)
    .join("\n")
  const channel = context.recentChannelMessages
    .map((m) => `- ${m.isBot ? "Agency" : m.userId}: ${m.text}`)
    .join("\n")
  const memory = context.memorySnippets
    .map((m) => `- ${m.content} (source: ${m.source})`)
    .join("\n")
  const research = context.researchNotes
    .map((n) => `- [${n.confidence}] ${n.finding}${n.url ? ` (${n.url})` : ""}`)
    .join("\n")

  return [
    "Thread messages:",
    thread || "(none)",
    "",
    "Recent channel messages:",
    channel || "(none)",
    "",
    "Relevant Client Memory:",
    memory || "(none)",
    "",
    "External Research (unverified — not client-confirmed; do not present as fact to the client):",
    research || "(none)",
  ].join("\n")
}

function renderPartialBrief(partialBrief: PartialBrief): string {
  const deferred = new Set(partialBrief.deferredFields ?? [])
  const cell = (field: LeanIntakeField, value: string | undefined): string => {
    if (present(value)) {
      return value as string
    }
    if (deferred.has(field)) {
      return field === "budgetSignal"
        ? "(open — client asked us to scope and propose a range; resolved, do not re-ask)"
        : "(deferred by client — resolved, do not re-ask)"
    }
    return "(missing)"
  }

  const fields = [
    `Goal / outcome: ${cell("goal", partialBrief.goal)}`,
    `Service category: ${cell("serviceCategory", partialBrief.serviceCategory)}`,
    `Deliverables: ${cell("deliverables", partialBrief.deliverables)}`,
    `Deadline / urgency: ${cell("deadline", partialBrief.deadline)}`,
    `Budget signal: ${cell("budgetSignal", partialBrief.budgetSignal)}`,
    `References: ${partialBrief.references?.join(", ") ?? "(none)"}`,
    `Constraints: ${partialBrief.constraints?.join(", ") ?? "(none)"}`,
  ]
  return fields.join("\n")
}

function zodBriefToPartialBrief(brief: {
  goal?: string | undefined
  serviceCategory?: string | undefined
  deliverables?: string | undefined
  deadline?: string | undefined
  budgetSignal?: string | undefined
  references?: string[] | undefined
  constraints?: string[] | undefined
}): PartialBrief {
  return {
    ...(brief.goal !== undefined ? { goal: brief.goal } : {}),
    ...(brief.serviceCategory !== undefined ? { serviceCategory: brief.serviceCategory } : {}),
    ...(brief.deliverables !== undefined ? { deliverables: brief.deliverables } : {}),
    ...(brief.deadline !== undefined ? { deadline: brief.deadline } : {}),
    ...(brief.budgetSignal !== undefined ? { budgetSignal: brief.budgetSignal } : {}),
    ...(brief.references !== undefined ? { references: brief.references } : {}),
    ...(brief.constraints !== undefined ? { constraints: brief.constraints } : {}),
  }
}
