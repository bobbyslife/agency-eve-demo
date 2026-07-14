/**
 * Client Response Agent.
 *
 * Answers bounded follow-up questions from the client after the approved
 * next-step message has been delivered. The agent only references the standard
 * delivery message the client already received; it never sees internal Quote
 * line items, assumptions, the admin's internal approval note, or admin
 * discussion.
 *
 * If the client's question goes beyond what that message covers (e.g., a scope
 * change or new requirement), the agent signals that the conversation should be
 * handed back to the Intake Agent.
 *
 * The reasoning is a single LLM call (Vercel AI SDK): production wires the
 * configured Agency model; tests inject a fake `ClientResponseLlm`.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateObject, type LanguageModel, zodSchema } from "ai"
import { z } from "zod"
import { buildClientApprovalMessage } from "../../client-messenger/deliver"
import { env } from "../../env"
import { normalizeIntakeModelId } from "../../intake/agent"
import { AGENCY_IDENTITY_PROMPT, PROPAGANDA_HOUSE_VOICE_PROMPT } from "../../intake/prompts"
import { aiTelemetry } from "../../observability/langfuse"
import { quotePageUrl } from "../../quote/page/url"
import { getLatestQuoteForRequest } from "../../quote/store"
import type { ClientId, Quote, Request, RequestId, SlackDomainEvent } from "../../shared/types"

export interface ClientResponseInput {
  readonly event: SlackDomainEvent
  readonly request: Request
  readonly clientId: ClientId
}

export type ClientResponseResult =
  | {
      readonly kind: "respond"
      readonly text: string
    }
  | {
      readonly kind: "routeToIntake"
      readonly reason: string
    }

/** Everything the response LLM is allowed to see. Deliberately bounded. */
export interface ClientResponseContext {
  /** The client's latest follow-up question. */
  readonly question: string
  /**
   * The standard delivery message the client already received. This is the
   * ONLY project detail the agent may reference — never the internal Quote.
   */
  readonly approvedMessage: string
}

/** Port for the LLM-backed client-response reasoning. */
export interface ClientResponseLlm {
  readonly generateResponse: (context: ClientResponseContext) => Promise<ClientResponseResult>
}

export interface ClientResponseDeps {
  readonly getLatestQuoteForRequest: (requestId: RequestId) => Promise<Quote | undefined>
  readonly llm: ClientResponseLlm
}

async function defaultGetLatestQuoteForRequest(requestId: RequestId): Promise<Quote | undefined> {
  return getLatestQuoteForRequest(requestId)
}

/**
 * Resolve the Agency model id — reuses the shared intake normalization so both
 * agents always run on the same model logic.
 */
const normalizeModelId = normalizeIntakeModelId

function defaultModel(): LanguageModel {
  return anthropic(normalizeModelId(env.INTAKE_MODEL)) as unknown as LanguageModel
}

const responseSchema = z.object({
  kind: z
    .enum(["respond", "routeToIntake"])
    .describe(
      "'respond' when the question can be answered from the approved next-step message; 'routeToIntake' when it asks for a scope change, a new requirement, a revised price/timeline, or anything the approved message does not cover.",
    ),
  text: z
    .string()
    .default("")
    .describe(
      "When kind is 'respond', the message sent verbatim to the client — concise, in house voice, grounded ONLY in the approved next-step message. Empty when routing to intake.",
    ),
  reason: z
    .string()
    .default("")
    .describe(
      "When kind is 'routeToIntake', a short internal note (never shown to the client) explaining why this needs intake, e.g. 'client asked to change the scope'. Empty when responding.",
    ),
})

function clientResponseSystemPrompt(): string {
  return [
    AGENCY_IDENTITY_PROMPT,
    PROPAGANDA_HOUSE_VOICE_PROMPT,
    "The client has already received their approved next-step message (their quote link and how to book a call). They just sent a follow-up in that same thread. Decide how to handle it.",
    "You may reference ONLY the approved next-step message shown below. You do NOT have access to the internal quote — no line items, prices beyond what that message says, assumptions, or the team's internal notes. Never invent or imply details that aren't in that message.",
    "If the follow-up is a bounded question you can answer from the approved message (for example asking what happens next, how to book the call, or where the quote is), set `kind` to 'respond' and write a short, natural reply in house voice. Point them back to the approved next steps rather than inventing new commitments.",
    "If the follow-up asks to change the scope, budget, timeline, or deliverables, adds a new requirement, disputes the quote, or otherwise goes beyond what the approved message covers, set `kind` to 'routeToIntake' with a short internal `reason`. Do NOT try to negotiate, re-quote, or promise changes yourself — the intake team handles that.",
    "When in doubt about whether something is a real change vs. a simple question, prefer routing to intake rather than guessing at an answer you cannot back up.",
    "Never reveal internal pricing logic, assumptions, or that a routing decision is happening. Keep any client-facing text calm, brief, and free of chatbot polish.",
    "Reply in the requested JSON format only. When responding, the `text` field is sent verbatim to the client, so it must read like a natural human message.",
  ].join(" ")
}

function clientResponseUserPrompt(context: ClientResponseContext): string {
  return [
    "Approved next-step message the client already received (your only source of truth):",
    context.approvedMessage,
    "",
    "Client's follow-up:",
    context.question,
    "",
    "Decide whether to respond or route to intake.",
  ].join("\n")
}

/**
 * Create the production Client Response LLM backed by the Vercel AI SDK.
 *
 * The model is configurable by the caller; production uses the configured
 * Agency model and tests inject a fake `ClientResponseLlm` instead.
 */
export function createClientResponseLlm(model: LanguageModel): ClientResponseLlm {
  return {
    async generateResponse(context: ClientResponseContext): Promise<ClientResponseResult> {
      const { object } = await generateObject({
        model,
        schema: zodSchema(responseSchema),
        system: clientResponseSystemPrompt(),
        prompt: clientResponseUserPrompt(context),
        telemetry: aiTelemetry("client-response"),
      })

      if (object.kind === "routeToIntake") {
        return {
          kind: "routeToIntake",
          reason: object.reason.trim() || "Client follow-up goes beyond the approved message",
        }
      }

      // Guard against an empty `respond` — fall back to routing rather than
      // sending the client a blank message.
      const text = object.text.trim()
      if (!text) {
        return {
          kind: "routeToIntake",
          reason: "Model produced no client-facing response",
        }
      }

      return { kind: "respond", text }
    },
  }
}

const defaultDeps: ClientResponseDeps = {
  getLatestQuoteForRequest: defaultGetLatestQuoteForRequest,
  llm: createClientResponseLlm(defaultModel()),
}

/**
 * Generate a concise, professional follow-up response.
 *
 * - Only fields follow-ups once the quote has actually been approved and sent;
 *   otherwise the conversation goes back to Intake.
 * - The LLM decides whether the question can be answered from the approved
 *   message or whether it implies a change/new requirement that needs intake.
 */
export async function runClientResponse(
  input: ClientResponseInput,
  deps: ClientResponseDeps = defaultDeps,
): Promise<ClientResponseResult> {
  const { event, request } = input

  const quote = await deps.getLatestQuoteForRequest(request.id)

  // Only field follow-ups once the quote has actually been approved and sent.
  // The reference text is the standard delivery message the client already saw
  // — never the internal approval note stored on the Quote.
  if (!quote?.approvedAt) {
    return {
      kind: "routeToIntake",
      reason: "No approved quote available",
    }
  }

  const approvedMessage = buildClientApprovalMessage(quotePageUrl(quote.id))

  return deps.llm.generateResponse({
    question: event.text,
    approvedMessage,
  })
}
