/**
 * Shared schema declarations for Eve subagents.
 *
 * Eve's `defineAgent` / `defineTool` accept plain JSON Schema objects (Zod v3
 * does not implement Standard Schema, so we keep JSON Schema for the runtime
 * contract). The Zod parsers below are used by the backend adapter and by tool
 * `execute` bodies to validate inputs/outputs at runtime.
 */

import { z } from "zod"

/**
 * Structured output of the research subagent: raw, source-cited findings for a
 * single topic. The subagent never sees the Request id and never persists —
 * the backend (`runResearchPass`) scores and stores these against the trusted
 * requestId it already holds, so no id crosses the model boundary.
 */
export const researchOutputSchema = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          finding: { type: "string" },
          url: { type: "string" },
          source: { type: "string" },
        },
        required: ["finding", "url", "source"],
      },
    },
  },
  required: ["findings"],
} as const

export const onboardingOutputSchema = {
  type: "object",
  properties: {
    reply: { type: "string" },
    completed: { type: "boolean" },
    memoryRecords: {
      type: "array",
      items: {
        type: "object",
        properties: {
          content: { type: "string" },
          source: { type: "string" },
        },
        required: ["content"],
      },
    },
  },
  required: ["reply", "completed"],
} as const

export const memoryOutputSchema = {
  type: "object",
  properties: {
    operation: { type: "string", enum: ["retrieve", "record", "onboard"] },
    snippets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          memoryId: { type: "string" },
          content: { type: "string" },
          source: { type: "string" },
          relevanceScore: { type: "number" },
        },
        required: ["memoryId", "content", "source"],
      },
    },
    memoryId: { type: "string" },
    clientId: { type: "string" },
    workspaceId: { type: "string" },
    memoryIds: { type: "array", items: { type: "string" } },
  },
  required: ["operation"],
} as const

export const memoryToolInputSchema = {
  type: "object",
  properties: {
    operation: { type: "string", enum: ["retrieve", "record", "onboard"] },
    clientId: { type: "string" },
    query: { type: "string" },
    limit: { type: "number" },
    content: { type: "string" },
    source: { type: "string" },
    sourceUrl: { type: "string" },
    slackWorkspaceId: { type: "string" },
    slackTeamName: { type: "string" },
    slackDomain: { type: "string" },
    installedByUserId: { type: "string" },
  },
  required: ["operation"],
} as const

// Quote drafting does not route through Eve (see src/quote/draft-runner.ts), so
// there are no quote message/output schemas here. The quote output is validated
// by `quoteDraftSchema` in src/quote/draft.ts at the point of generation.

export const researchFindingSchema = z.object({
  finding: z.string().min(1),
  url: z.string().optional(),
  source: z.string(),
})

export const researchResultSchema = z.object({
  findings: z.array(researchFindingSchema),
})

export const onboardingResultSchema = z.object({
  reply: z.string().min(1),
  completed: z.boolean(),
  memoryRecords: z
    .array(
      z.object({
        content: z.string().min(1),
        source: z.string().optional().or(z.undefined()),
      }),
    )
    .optional(),
})

export const memorySnippetSchema = z.object({
  memoryId: z.string(),
  content: z.string(),
  source: z.string(),
  relevanceScore: z.number().optional(),
})

export const memoryResultSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("retrieve"),
    snippets: z.array(memorySnippetSchema),
  }),
  z.object({
    operation: z.literal("record"),
    memoryId: z.string(),
  }),
  z.object({
    operation: z.literal("onboard"),
    clientId: z.string(),
    workspaceId: z.string(),
    memoryIds: z.array(z.string()),
  }),
])

export const memoryToolInputParser = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("retrieve"),
    clientId: z.string(),
    query: z.string(),
    limit: z.number().optional(),
  }),
  z.object({
    operation: z.literal("record"),
    clientId: z.string(),
    content: z.string(),
    source: z.string().optional(),
    sourceUrl: z.string().optional(),
  }),
  z.object({
    operation: z.literal("onboard"),
    slackWorkspaceId: z.string(),
    slackTeamName: z.string().optional(),
    slackDomain: z.string().optional(),
    installedByUserId: z.string(),
  }),
])

export type ResearchFinding = z.infer<typeof researchFindingSchema>
export type ParsedMemoryToolInput = z.infer<typeof memoryToolInputParser>
