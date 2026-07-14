/**
 * Typed Eve HTTP client adapter for backend invocation of subagents.
 *
 * Backend code in `src/` uses this adapter to send backend-only commands to the
 * root agent. The root agent delegates to the appropriate subagent tool and
 * returns structured output. This module never mutates Request lifecycle or
 * sends Slack messages.
 */

import type { MessageResponse } from "eve/client"
import { Client } from "eve/client"
import { env } from "../../env"
import type { OnboardingScanResult } from "../../memory/onboarding"
import { withLangfuseSpan } from "../../observability/langfuse"
import type { ClientId, MemoryId, MemorySnippet } from "../../shared/types"
import {
  ClientId as makeClientId,
  MemoryId as makeMemoryId,
  WorkspaceId as makeWorkspaceId,
} from "../../shared/types"
import { memoryOutputSchema, onboardingOutputSchema, researchOutputSchema } from "./schemas"

export type OutputSchema =
  | typeof researchOutputSchema
  | typeof memoryOutputSchema
  | typeof onboardingOutputSchema

import { memoryResultSchema, onboardingResultSchema, researchResultSchema } from "./schemas"
import type {
  MemorySubagentMessage,
  OnboardingSubagentMessage,
  OnboardingSubagentResult,
  ResearchSubagentMessage,
} from "./types"

/** A raw, source-cited finding returned by the research subagent for one topic. */
export interface ResearchTopicFinding {
  readonly finding: string
  readonly url?: string
  readonly source: string
}

export interface EveClient {
  /**
   * Run the research subagent's bounded agentic loop for a single topic and
   * return its raw findings. No Request id is sent; the backend scores and
   * persists the findings against the requestId it already holds.
   */
  readonly invokeResearchTopic: (
    topic: string,
    query: string,
  ) => Promise<ReadonlyArray<ResearchTopicFinding>>

  readonly invokeMemoryRetrieve: (
    clientId: ClientId,
    query: string,
    limit?: number,
  ) => Promise<ReadonlyArray<MemorySnippet>>

  readonly invokeMemoryRecord: (input: {
    readonly clientId: ClientId
    readonly content: string
    readonly source?: string
    readonly sourceUrl?: string
  }) => Promise<MemoryId>

  readonly invokeMemoryOnboard: (input: {
    readonly slackWorkspaceId: string
    readonly slackTeamName?: string
    readonly slackDomain?: string
    readonly installedByUserId: string
  }) => Promise<OnboardingScanResult>

  readonly invokeOnboardingConversation: (input: {
    readonly clientId: ClientId
    readonly message: string
    readonly memorySnippets: ReadonlyArray<MemorySnippet>
    readonly isFirstMessage: boolean
    readonly onboardingCompleted: boolean
  }) => Promise<OnboardingSubagentResult>
}

export interface EveClientOptions {
  readonly host?: string
  readonly token?: string
  readonly client?: Client
}

export function resolveEveHost(
  envVars: {
    readonly EVE_HOST?: string | undefined
    readonly VERCEL_PROJECT_PRODUCTION_URL?: string | undefined
    readonly VERCEL_URL?: string | undefined
  } = env,
): string {
  if (envVars.EVE_HOST) {
    return envVars.EVE_HOST
  }
  if (envVars.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${envVars.VERCEL_PROJECT_PRODUCTION_URL}`
  }
  if (envVars.VERCEL_URL) {
    return `https://${envVars.VERCEL_URL}`
  }
  return "http://localhost:3000"
}

export function createEveClient(options?: EveClientOptions): EveClient {
  const host = options?.host ?? resolveEveHost()
  const token = options?.token ?? env.EVE_API_TOKEN
  const client =
    options?.client ??
    new Client({
      host,
      ...(token ? { auth: { bearer: token } } : {}),
    })

  async function sendOnce(message: unknown, outputSchema: OutputSchema): Promise<unknown> {
    const session = client.session()
    const response: MessageResponse<unknown> = await session.send({
      message: JSON.stringify(message),
      outputSchema,
    })

    const result = await response.result()

    if (result.status === "failed") {
      throw new EveSubagentError(`Eve session failed: ${result.sessionId}`)
    }

    if (result.data === undefined) {
      throw new EveSubagentError("Eve subagent returned no structured data")
    }

    return result.data
  }

  async function send(message: unknown, outputSchema: OutputSchema): Promise<unknown> {
    // The subagent's LLM loop runs inside the eve runtime, out of reach of this
    // process's OTel tracing — so the whole invocation is recorded as one
    // Langfuse span (named after the command) with its message and result,
    // nesting under whatever trace is active (e.g. the Slack turn).
    const command =
      typeof message === "object" && message !== null && "command" in message
        ? String((message as { command: unknown }).command)
        : "unknown"

    return withLangfuseSpan({ name: `eve-subagent:${command}`, input: message }, async () => {
      // A subagent turn occasionally ends without emitting the structured output
      // (the model replies in prose and stops), which surfaces as "no structured
      // data". That is transient, so retry once on a fresh session before giving
      // up — a genuine `failed` status or a second empty result still throws.
      try {
        return await sendOnce(message, outputSchema)
      } catch (error) {
        if (error instanceof EveSubagentError) {
          console.warn("Eve subagent: retrying after empty/failed result", { error: String(error) })
          return await sendOnce(message, outputSchema)
        }
        throw error
      }
    })
  }

  return {
    async invokeResearchTopic(topic, query) {
      const message: ResearchSubagentMessage = { command: "research_topic", topic, query }
      const data = await send(message, researchOutputSchema)
      const parsed = researchResultSchema.parse(data)

      return parsed.findings.map(
        (f): ResearchTopicFinding => ({
          finding: f.finding,
          ...(f.url ? { url: f.url } : {}),
          source: f.source,
        }),
      )
    },

    async invokeMemoryRetrieve(clientId, query, limit = 5) {
      const message: MemorySubagentMessage = {
        command: "retrieve_memory",
        operation: "retrieve",
        clientId,
        query,
        limit,
      }
      const data = await send(message, memoryOutputSchema)
      const parsed = memoryResultSchema.parse(data)

      if (parsed.operation !== "retrieve") {
        throw new EveSubagentError(`Expected memory retrieve result, got ${parsed.operation}`)
      }

      return parsed.snippets.map(
        (snippet): MemorySnippet => ({
          memoryId: makeMemoryId(snippet.memoryId),
          content: snippet.content,
          source: snippet.source,
          relevanceScore: snippet.relevanceScore ?? 0,
        }),
      )
    },

    async invokeMemoryRecord(input) {
      const message: MemorySubagentMessage = {
        command: "record_memory",
        operation: "record",
        clientId: input.clientId,
        content: input.content,
        source: input.source,
        sourceUrl: input.sourceUrl,
      }
      const data = await send(message, memoryOutputSchema)
      const parsed = memoryResultSchema.parse(data)

      if (parsed.operation !== "record") {
        throw new EveSubagentError(`Expected memory record result, got ${parsed.operation}`)
      }

      return makeMemoryId(parsed.memoryId)
    },

    async invokeMemoryOnboard(input) {
      const message: MemorySubagentMessage = {
        command: "onboard_client",
        operation: "onboard",
        slackWorkspaceId: input.slackWorkspaceId,
        slackTeamName: input.slackTeamName,
        slackDomain: input.slackDomain,
        installedByUserId: input.installedByUserId,
      }
      const data = await send(message, memoryOutputSchema)
      const parsed = memoryResultSchema.parse(data)

      if (parsed.operation !== "onboard") {
        throw new EveSubagentError(`Expected memory onboard result, got ${parsed.operation}`)
      }

      return {
        clientId: makeClientId(parsed.clientId),
        workspaceId: makeWorkspaceId(parsed.workspaceId),
        memoryIds: parsed.memoryIds.map((id) => makeMemoryId(id)),
      }
    },

    async invokeOnboardingConversation(input): Promise<OnboardingSubagentResult> {
      const message: OnboardingSubagentMessage = {
        command: "run_onboarding_conversation",
        clientId: input.clientId,
        message: input.message,
        memorySnippets: input.memorySnippets.map((snippet) => ({
          memoryId: snippet.memoryId,
          content: snippet.content,
          source: snippet.source,
          relevanceScore: snippet.relevanceScore,
        })),
        isFirstMessage: input.isFirstMessage,
        onboardingCompleted: input.onboardingCompleted,
      }
      const data = await send(message, onboardingOutputSchema)
      const parsed = onboardingResultSchema.parse(data)

      const memoryRecords =
        parsed.memoryRecords?.map((record) => ({
          content: record.content,
          source: record.source ?? "client.onboarding.answer",
        })) ?? []

      for (const record of memoryRecords) {
        await this.invokeMemoryRecord({
          clientId: input.clientId,
          content: record.content,
          source: record.source,
        })
      }

      return {
        reply: parsed.reply,
        completed: parsed.completed,
        memoryRecords,
      }
    },
  }
}

export class EveSubagentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EveSubagentError"
  }
}
