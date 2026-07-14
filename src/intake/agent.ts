/**
 * Intake Agent orchestrator.
 *
 * Carries a client thread from first mention through to a confirmed Brief.
 * The agent is stateless across turns: it rebuilds context from Slack, merges
 * any new information into the partial Brief stored on the Request, and decides
 * whether to ask a follow-up, run a Research Pass, present a summary, or
 * confirm the Brief.
 */

import { anthropic } from "@ai-sdk/anthropic"
import type { LanguageModel } from "ai"
import { eq } from "drizzle-orm"
import { createEveClient } from "../agents/eve/client"
import { startQuoteDrafting } from "../agents/quote-agent/tools"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { env } from "../env"
import { transition as defaultTransition } from "../lifecycle/manager"
import { type ResearchTopic, runResearchPass } from "../research/runner"
import type {
  Brief,
  ClientId,
  Request,
  RequestId,
  ResearchNote,
  SlackDomainEvent,
} from "../shared/types"
import type { SlackPostResult } from "../slack/messenger"
import {
  sendThreadReply as defaultSendThreadReply,
  getSlackTokenForWorkspace,
} from "../slack/messenger"
import { saveConfirmedBrief as defaultSaveConfirmedBrief } from "./brief"
import { buildIntakeContext as defaultBuildContext, type IntakeContext } from "./context"
import {
  createIntakeLlm,
  type IntakeLlm,
  type IntakeMode,
  LEAN_INTAKE_FIELDS,
  type LeanIntakeField,
  materializeDeferrals,
  type PartialBrief,
  unresolvedFields,
} from "./questions"

export interface RunIntakeInput {
  readonly event: SlackDomainEvent
  readonly request: Request
  readonly clientId: ClientId
  /**
   * Raw Slack team id (`T…`) of the originating workspace, used solely for
   * persona routing.
   *
   * Persona selection keys off the Slack team id, not the internal Client
   * Workspace id. The legacy Hono transport leaves this undefined because its
   * `event.workspaceId` already carries the Slack team id; the self-hosted eve
   * channel sets it explicitly because its `event.workspaceId` is the internal
   * Client Workspace record id, which can never equal `PROPAGANDA_WORKSPACE_ID`.
   */
  readonly slackTeamId?: string
}

export interface IntakeAgentResult {
  readonly status: "Clarifying" | "Researching" | "BriefConfirmed" | "ignored"
  readonly summary?: string
  readonly brief?: Brief
}

export interface IntakeAgentDependencies {
  readonly buildContext: (
    event: SlackDomainEvent,
    clientId: ClientId,
    requestId: RequestId,
  ) => Promise<IntakeContext>
  readonly llm: (mode: IntakeMode) => IntakeLlm
  readonly transition: (input: {
    readonly requestId: RequestId
    readonly from: Request["status"]
    readonly to: Request["status"]
    readonly actor: string
    readonly note?: string
  }) => Promise<void>
  readonly sendThreadReply: (event: SlackDomainEvent, text: string) => Promise<SlackPostResult>
  readonly runResearchPass: (
    requestId: RequestId,
    topics: ReadonlyArray<ResearchTopic>,
  ) => Promise<ReadonlyArray<ResearchNote>>
  readonly saveConfirmedBrief: (
    requestId: RequestId,
    brief: PartialBrief,
  ) => Promise<{
    readonly brief: Brief
    readonly isNew: boolean
  }>
  readonly updateRequestContext: (
    requestId: RequestId,
    context: Readonly<Record<string, unknown>>,
  ) => Promise<void>
  /**
   * Hook fired once the client confirms the Brief. By default this kicks off
   * quote drafting + the admin handoff (`startQuoteDrafting`). It runs
   * best-effort: a failure is logged and must not break the client turn.
   */
  readonly onBriefConfirmed: (requestId: RequestId, brief: Brief) => Promise<void>
}

interface IntakeContextState {
  readonly partialBrief?: PartialBrief
  readonly pendingSummary?: string
}

const INTAKE_STATUSES: readonly Request["status"][] = [
  "Mentioned",
  "Clarifying",
  "Researching",
  "NeedsClientInfo",
]

/**
 * Decide whether a turn runs the internal or client intake persona.
 *
 * The internal persona is reserved for the Propaganda review channel inside the
 * Propaganda Workspace. Both halves are matched against Slack ids: the review
 * channel id (`PROPAGANDA_REVIEW_CHANNEL_ID`) and the Slack team id
 * (`PROPAGANDA_WORKSPACE_ID`).
 *
 * Pass `slackTeamId` when the caller's `event.workspaceId` is an internal
 * Client Workspace record id rather than a raw Slack team id (the self-hosted
 * eve channel does this). When omitted, `event.workspaceId` is used directly,
 * which is correct for the legacy Hono transport where it already holds the
 * Slack team id.
 */
export function resolveIntakeMode(event: SlackDomainEvent, slackTeamId?: string): IntakeMode {
  const override = localIntakeModeOverride()
  if (override) {
    return override
  }

  const teamId = slackTeamId ?? event.workspaceId

  if (
    env.PROPAGANDA_WORKSPACE_ID !== undefined &&
    teamId === env.PROPAGANDA_WORKSPACE_ID &&
    event.channelId === env.PROPAGANDA_REVIEW_CHANNEL_ID
  ) {
    return "internal"
  }

  return "client"
}

function localIntakeModeOverride(): IntakeMode | undefined {
  const override = process.env["AGENCY_INTAKE_MODE"]
  if (override !== "client" && override !== "internal") {
    return undefined
  }
  if (process.env["VERCEL"] === "1" || process.env["NODE_ENV"] === "production") {
    return undefined
  }
  return override
}

/**
 * Run one intake turn for a Slack event.
 *
 * The function reads thread history, channel context, and memory; asks missing
 * questions; runs bounded Research Passes when needed; summarises the Brief;
 * and confirms it with the client.
 */
export async function runIntake(
  input: RunIntakeInput,
  deps: IntakeAgentDependencies = defaultDependencies(),
): Promise<IntakeAgentResult> {
  const { request, clientId } = input

  if (!INTAKE_STATUSES.includes(request.status)) {
    return { status: "ignored" }
  }

  const mode = resolveIntakeMode(input.event, input.slackTeamId)
  const llm = deps.llm(mode)
  const intakeState = readIntakeState(request)

  if (intakeState.pendingSummary) {
    const context = await deps.buildContext(input.event, clientId, request.id)
    return runSummaryTurn(input, context, intakeState.partialBrief ?? {}, deps, llm)
  }

  return handleCollection(input, clientId, intakeState, deps, llm)
}

async function handleCollection(
  input: RunIntakeInput,
  clientId: ClientId,
  state: IntakeContextState,
  deps: IntakeAgentDependencies,
  llm: IntakeLlm,
): Promise<IntakeAgentResult> {
  const { event, request } = input

  await ensureClarifyingStatus(request, event.userId, deps)

  const context = await deps.buildContext(event, clientId, request.id)
  const questionResult = await llm.generateQuestion(context, state.partialBrief ?? {})
  const updatedPartialBrief = mergePartialBrief(state.partialBrief, questionResult.updatedBrief)

  if (unresolvedFields(updatedPartialBrief).length === 0) {
    return runSummaryTurn(input, context, updatedPartialBrief, deps, llm)
  }

  if (questionResult.researchTopics.length > 0) {
    return askAfterResearch(input, context, updatedPartialBrief, questionResult, deps)
  }

  await deps.sendThreadReply(event, questionResult.question)
  await updateIntakeState(request, { partialBrief: updatedPartialBrief }, deps)
  return { status: "Clarifying" }
}

/**
 * Run a playback-and-close turn, owned end-to-end by the summary LLM.
 *
 * Once the lean Brief is complete, the summary model plays the project back,
 * folds in any correction the client asks for, and decides when the client has
 * approved. When it returns `confirmed`, we persist the Brief, move the Request
 * to `BriefConfirmed`, and clear intake state so later stray messages fall out
 * of the intake loop (`runIntake` ignores non-intake statuses). Otherwise we
 * keep the pending summary and wait for the next reply.
 *
 * The Request is guaranteed to be in `Clarifying` by the time we can confirm:
 * collection runs `ensureClarifyingStatus` before the Brief can complete, and a
 * pending summary can only exist after that. `Clarifying → BriefConfirmed` is
 * the single valid edge into a confirmed Brief.
 */
async function runSummaryTurn(
  input: RunIntakeInput,
  context: IntakeContext,
  partialBrief: PartialBrief,
  deps: IntakeAgentDependencies,
  llm: IntakeLlm,
): Promise<IntakeAgentResult> {
  const { event, request } = input
  const summaryResult = await llm.generateSummary(context, partialBrief)
  const mergedBrief = mergePartialBrief(partialBrief, summaryResult.brief)

  // The client disowned the recap (details aren't theirs / start over / a
  // different project). Discard the stored draft BEFORE replying: the reply and
  // the durable state must reset together, otherwise the dead draft's
  // `pendingSummary` keeps routing every later message back into this summary
  // loop and the disowned details resurface (the "60-second video" incident).
  if (summaryResult.restart && !summaryResult.confirmed) {
    await deps.updateRequestContext(request.id, withoutIntakeState(request.context))
    await deps.sendThreadReply(event, summaryResult.summary)
    return { status: "Clarifying", summary: summaryResult.summary }
  }

  if (summaryResult.confirmed) {
    const { brief, isNew } = await deps.saveConfirmedBrief(
      request.id,
      materializeDeferrals(mergedBrief),
    )

    if (isNew) {
      await deps.transition({
        requestId: request.id,
        from: "Clarifying",
        to: "BriefConfirmed",
        actor: event.userId,
        note: "Client confirmed Brief summary",
      })
      await deps.updateRequestContext(request.id, withoutIntakeState(request.context))

      // Hand the confirmed Brief off to quote drafting + admin review. Best-effort:
      // the client already got their sign-off, so a failure here (Eve down, review
      // channel unconfigured, etc.) is logged and leaves the Request at
      // BriefConfirmed for an admin or retry to pick up — it must not throw back
      // into the client turn.
      try {
        await deps.onBriefConfirmed(request.id, brief)
      } catch (error) {
        console.error("Brief confirmed but quote drafting / admin handoff failed", error)
      }
    }

    await deps.sendThreadReply(event, summaryResult.summary)

    return { status: "BriefConfirmed", brief }
  }

  await deps.sendThreadReply(event, summaryResult.summary)
  await updateIntakeState(
    request,
    { partialBrief: mergedBrief, pendingSummary: summaryResult.summary },
    deps,
  )

  return { status: "Clarifying", summary: summaryResult.summary }
}

async function askAfterResearch(
  input: RunIntakeInput,
  _context: IntakeContext,
  partialBrief: PartialBrief,
  questionResult: {
    readonly question: string
    readonly researchTopics: ReadonlyArray<ResearchTopic>
  },
  deps: IntakeAgentDependencies,
): Promise<IntakeAgentResult> {
  const { event, request } = input

  // Research is a silent, internal pass — never announce it to the client. The
  // old "Let me dig into {topics}…" holding message leaked researchTopics into
  // the channel; the only thing the client should ever see for this turn is the
  // clean follow-up question, posted once research has run.
  await deps.transition({
    requestId: request.id,
    from: "Clarifying",
    to: "Researching",
    actor: "system:intake",
    note: "Intake Agent requested a Research Pass",
  })

  // Research is best-effort context enrichment: a failure (Eve backend
  // unreachable, search source unconfigured, etc.) must not abort the intake
  // turn. Degrade to no notes, recover the status, and still ask the question
  // so the conversation keeps moving instead of dead-ending on a generic error.
  let noteCount = 0
  try {
    const notes = await deps.runResearchPass(request.id, questionResult.researchTopics)
    noteCount = notes.length
  } catch (error) {
    console.warn("Intake research pass failed; continuing without notes", error)
  }

  await deps.transition({
    requestId: request.id,
    from: "Researching",
    to: "Clarifying",
    actor: "system:intake",
    note: `Research Pass completed with ${noteCount} notes`,
  })
  await deps.sendThreadReply(event, questionResult.question)
  await updateIntakeState(request, { partialBrief }, deps)

  return { status: "Clarifying" }
}

async function ensureClarifyingStatus(
  request: Request,
  actor: string,
  deps: IntakeAgentDependencies,
): Promise<void> {
  if (request.status === "Clarifying" || request.status === "Researching") {
    return
  }

  const from = request.status
  await deps.transition({
    requestId: request.id,
    from,
    to: "Clarifying",
    actor,
    note: "Intake Agent started collecting Brief fields",
  })
}

async function updateIntakeState(
  request: Request,
  state: IntakeContextState,
  deps: IntakeAgentDependencies,
): Promise<void> {
  const existing = readIntakeState(request)
  await deps.updateRequestContext(request.id, {
    ...request.context,
    intake: {
      partialBrief: state.partialBrief ?? existing.partialBrief,
      pendingSummary: state.pendingSummary ?? existing.pendingSummary,
    },
  })
}

function readIntakeState(request: Request): IntakeContextState {
  const intake = request.context["intake"]
  if (typeof intake !== "object" || intake === null) {
    return {}
  }
  const state = intake as Record<string, unknown>
  const partialBrief = asPartialBrief(state["partialBrief"])
  const pendingSummary =
    typeof state["pendingSummary"] === "string" ? state["pendingSummary"] : undefined

  return {
    ...(partialBrief !== undefined ? { partialBrief } : {}),
    ...(pendingSummary !== undefined ? { pendingSummary } : {}),
  }
}

function asPartialBrief(value: unknown): PartialBrief | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined
  }
  const record = value as Record<string, unknown>
  const partial: PartialBrief = {
    ...(optionalString(record["goal"]) !== undefined
      ? { goal: optionalString(record["goal"]) }
      : {}),
    ...(optionalString(record["serviceCategory"]) !== undefined
      ? { serviceCategory: optionalString(record["serviceCategory"]) }
      : {}),
    ...(optionalString(record["deliverables"]) !== undefined
      ? { deliverables: optionalString(record["deliverables"]) }
      : {}),
    ...(optionalString(record["deadline"]) !== undefined
      ? { deadline: optionalString(record["deadline"]) }
      : {}),
    ...(optionalString(record["budgetSignal"]) !== undefined
      ? { budgetSignal: optionalString(record["budgetSignal"]) }
      : {}),
    ...(optionalStringArray(record["references"]) !== undefined
      ? { references: optionalStringArray(record["references"]) }
      : {}),
    ...(optionalStringArray(record["constraints"]) !== undefined
      ? { constraints: optionalStringArray(record["constraints"]) }
      : {}),
    ...(optionalDeferredFields(record["deferredFields"]) !== undefined
      ? { deferredFields: optionalDeferredFields(record["deferredFields"]) }
      : {}),
  }
  return Object.keys(partial).length > 0 ? partial : undefined
}

function optionalDeferredFields(value: unknown): readonly LeanIntakeField[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const fields = LEAN_INTAKE_FIELDS.filter((field) => value.includes(field))
  return fields.length > 0 ? fields : undefined
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function optionalStringArray(value: unknown): readonly string[] | undefined {
  if (Array.isArray(value)) {
    const strings = value.filter((item): item is string => typeof item === "string")
    if (strings.length > 0) {
      return strings
    }
  }
  return undefined
}

function mergePartialBrief(existing: PartialBrief | undefined, update: PartialBrief): PartialBrief {
  const base = existing ?? {}
  return {
    ...((nonEmpty(update.goal) ?? base.goal) !== undefined
      ? { goal: nonEmpty(update.goal) ?? base.goal }
      : {}),
    ...((nonEmpty(update.serviceCategory) ?? base.serviceCategory) !== undefined
      ? { serviceCategory: nonEmpty(update.serviceCategory) ?? base.serviceCategory }
      : {}),
    ...((nonEmpty(update.deliverables) ?? base.deliverables) !== undefined
      ? { deliverables: nonEmpty(update.deliverables) ?? base.deliverables }
      : {}),
    ...((nonEmpty(update.deadline) ?? base.deadline) !== undefined
      ? { deadline: nonEmpty(update.deadline) ?? base.deadline }
      : {}),
    ...((nonEmpty(update.budgetSignal) ?? base.budgetSignal) !== undefined
      ? { budgetSignal: nonEmpty(update.budgetSignal) ?? base.budgetSignal }
      : {}),
    ...((update.references ?? base.references) !== undefined
      ? { references: update.references ?? base.references }
      : {}),
    ...((update.constraints ?? base.constraints) !== undefined
      ? { constraints: update.constraints ?? base.constraints }
      : {}),
    // Deferral accumulates across turns: once the client hands a field back,
    // it stays resolved even if a later turn doesn't re-report it.
    ...(unionDeferred(base.deferredFields, update.deferredFields).length > 0
      ? { deferredFields: unionDeferred(base.deferredFields, update.deferredFields) }
      : {}),
  }
}

function unionDeferred(
  a: readonly LeanIntakeField[] | undefined,
  b: readonly LeanIntakeField[] | undefined,
): readonly LeanIntakeField[] {
  const set = new Set<LeanIntakeField>([...(a ?? []), ...(b ?? [])])
  return LEAN_INTAKE_FIELDS.filter((field) => set.has(field))
}

function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined
}

function withoutIntakeState(
  context: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const next: Record<string, unknown> = { ...context }
  delete next["intake"]
  return next
}

/**
 * Build a full set of intake dependencies, with selective overrides.
 *
 * Production surfaces that supply their own Slack transport (e.g. the eve
 * Slack channel, which posts via `ctx.thread` and reads context from the
 * Connect-authenticated thread) pass overrides for `sendThreadReply` and
 * `buildContext`; everything else keeps the database- and Eve-backed
 * defaults.
 */
export function createIntakeDependencies(
  overrides: Partial<IntakeAgentDependencies> = {},
): IntakeAgentDependencies {
  return { ...defaultDependencies(), ...overrides }
}

function defaultDependencies(): IntakeAgentDependencies {
  const eve = createEveClient()

  return {
    buildContext: async (event, clientId, requestId) => {
      const { WebClient } = await import("@slack/web-api")
      const botToken = await getSlackTokenForWorkspace(event.workspaceId)
      return defaultBuildContext({
        event,
        clientId,
        requestId,
        slackClient: new WebClient(botToken ?? undefined),
        retrieveMemory: eve.invokeMemoryRetrieve,
      })
    },
    llm: (mode) => createIntakeLlm(defaultModel(), mode),
    transition: defaultTransition,
    sendThreadReply: defaultSendThreadReply,
    // Research runs in-process as a backend orchestrator (like quote drafting):
    // it holds the trusted requestId and persists notes. When RESEARCH_SOURCE=
    // agent, its ResearchSource delegates the actual web research to the eve
    // research subagent, so the sandbox loop runs but no id crosses the model.
    runResearchPass,
    saveConfirmedBrief: defaultSaveConfirmedBrief,
    updateRequestContext: defaultUpdateRequestContext,
    onBriefConfirmed: async (requestId, brief) => {
      await startQuoteDrafting({ requestId, brief })
    },
  }
}

export function normalizeIntakeModelId(modelId: string | undefined): string {
  if (!modelId) return "claude-opus-4-8"
  if (modelId === "anthropic/claude-sonnet-4") return "claude-opus-4-8"
  return modelId.startsWith("anthropic/") ? modelId.slice("anthropic/".length) : modelId
}

function defaultModel(): LanguageModel {
  return anthropic(normalizeIntakeModelId(env.INTAKE_MODEL)) as unknown as LanguageModel
}

async function defaultUpdateRequestContext(
  requestId: RequestId,
  context: Readonly<Record<string, unknown>>,
): Promise<void> {
  const db = getDb()
  await db
    .update(schema.requests)
    .set({ context: { ...context }, updatedAt: new Date() })
    .where(eq(schema.requests.id, requestId as string))
}
