/**
 * Memory Agent tools.
 *
 * Backwards-compatible re-exports that delegate to the Eve subagent client.
 * New code should import from `../../agents/eve/client` directly.
 */

import type { OnboardingScanInput, OnboardingScanResult } from "../../memory/onboarding"
import type { SaveMemoryInput } from "../../memory/store"
import type { ClientId, MemoryId, MemorySnippet } from "../../shared/types"
import { createEveClient } from "../eve/client"

export interface RetrieveMemoryInput {
  readonly clientId: ClientId
  readonly query: string
  readonly limit?: number
}

/**
 * Retrieve relevant Client Memory snippets for the current thread context.
 */
export async function retrieveMemory(
  input: RetrieveMemoryInput,
): Promise<readonly MemorySnippet[]> {
  return createEveClient().invokeMemoryRetrieve(input.clientId, input.query, input.limit)
}

/**
 * Record a confirmed fact about a Client as memory.
 */
export async function recordConfirmedMemory(input: SaveMemoryInput): Promise<MemoryId> {
  return createEveClient().invokeMemoryRecord({
    clientId: input.clientId,
    content: input.content,
    source: input.source || "conversation.confirmed",
    ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
  })
}

/**
 * Run the install-time Onboarding Scan for a newly installed Client Workspace.
 */
export async function runOnboardingScan(input: OnboardingScanInput): Promise<OnboardingScanResult> {
  return createEveClient().invokeMemoryOnboard(input)
}

export type { OnboardingScanInput, OnboardingScanResult }
