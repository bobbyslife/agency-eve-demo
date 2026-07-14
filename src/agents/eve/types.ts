/**
 * TypeScript contracts for subagent messages and results.
 *
 * These types describe what the backend serialises into each subagent's
 * `message` field and what it expects back in `result.data`. They are owned by
 * `src/` so that the Eve layer and the backend orchestration stay in sync.
 */

import type { ClientId } from "../../shared/types"

/**
 * Research is invoked one topic at a time. The subagent runs a bounded agentic
 * loop in its sandbox (web_search + web_fetch) and returns raw, source-cited
 * findings. It deliberately never receives the Request id: scoring and
 * persistence happen backend-side in `runResearchPass`, which holds the trusted
 * requestId, so no id ever crosses the model boundary.
 */
export interface ResearchSubagentMessage {
  readonly command: "research_topic"
  readonly topic: string
  readonly query: string
}

export interface ResearchSubagentResult {
  readonly findings: ReadonlyArray<{
    readonly finding: string
    readonly url?: string
    readonly source: string
  }>
}

// Quote drafting and Quote PDF rendering no longer route through Eve:
// `runQuoteDraft` (src/quote/draft-runner.ts) drafts the quote and
// `renderHtmlToPdf` (src/quote/pdf/render.ts) renders the PDF via Apify, both as
// plain backend work — so there are no quote subagent message/result types here.

export interface OnboardingSubagentMessage {
  readonly command: "run_onboarding_conversation"
  readonly clientId: ClientId
  readonly message: string
  readonly memorySnippets: ReadonlyArray<MemorySnippetOutput>
  readonly isFirstMessage: boolean
  readonly onboardingCompleted: boolean
}

export interface OnboardingSubagentResult {
  readonly reply: string
  readonly completed: boolean
  readonly memoryRecords?: ReadonlyArray<{ readonly content: string; readonly source?: string }>
}

export type MemorySubagentMessage =
  | {
      readonly command: "retrieve_memory"
      readonly operation: "retrieve"
      readonly clientId: ClientId
      readonly query: string
      readonly limit?: number
    }
  | {
      readonly command: "record_memory"
      readonly operation: "record"
      readonly clientId: ClientId
      readonly content: string
      readonly source?: string | undefined
      readonly sourceUrl?: string | undefined
    }
  | {
      readonly command: "onboard_client"
      readonly operation: "onboard"
      readonly slackWorkspaceId: string
      readonly slackTeamName?: string | undefined
      readonly slackDomain?: string | undefined
      readonly installedByUserId: string
    }

export interface MemorySnippetOutput {
  readonly memoryId: string
  readonly content: string
  readonly source: string
  readonly relevanceScore?: number
}

export type MemorySubagentResult =
  | { readonly operation: "retrieve"; readonly snippets: ReadonlyArray<MemorySnippetOutput> }
  | { readonly operation: "record"; readonly memoryId: string }
  | {
      readonly operation: "onboard"
      readonly clientId: string
      readonly workspaceId: string
      readonly memoryIds: ReadonlyArray<string>
    }
