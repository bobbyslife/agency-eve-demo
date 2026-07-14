/**
 * Langfuse observability — tracing and user-feedback scores.
 *
 * This module owns all Langfuse wiring so the rest of the codebase only sees
 * small, purpose-named helpers:
 *
 * - `withSlackTurnTrace` wraps one inbound Slack turn in a Langfuse trace.
 *   AI SDK calls made inside the turn (with `telemetry: aiTelemetry(...)`)
 *   nest under it automatically via OpenTelemetry context propagation.
 * - `clientReplyTraceMetadata` links an outgoing client-facing Slack message
 *   to the active trace: it records the reply as the trace output and returns
 *   Slack message metadata carrying the trace id. Slack echoes that metadata
 *   back in `block_actions` payloads, so a later feedback click can be scored
 *   against the exact trace that produced the reply — no DB mapping needed.
 * - `recordUserFeedbackScore` turns a 👍/👎 click into a `user-thumbs`
 *   BOOLEAN score on that trace.
 *
 * Everything no-ops when LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY are unset,
 * so local dev and tests run without a Langfuse project.
 */

import { LangfuseClient } from "@langfuse/client"
import { LangfuseSpanProcessor } from "@langfuse/otel"
import {
  getActiveTraceId,
  propagateAttributes,
  setActiveTraceIO,
  setLangfuseTracerProvider,
  startActiveObservation,
} from "@langfuse/tracing"
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node"
import { env } from "../env"

/**
 * Score name for the Slack 👍/👎 feedback buttons. Named after the signal
 * source (not what we hope it measures) per Langfuse naming guidance, and
 * used consistently for every client-facing reply across the app.
 */
export const USER_FEEDBACK_SCORE_NAME = "user-thumbs"

/**
 * Slack message-metadata event type that carries the Langfuse trace id on
 * client-facing replies. Slack echoes message metadata back inside
 * `block_actions` payloads, which is how a feedback click finds its trace.
 */
export const LANGFUSE_SLACK_METADATA_EVENT_TYPE = "agency_langfuse_trace"

/** Minimal Slack message-metadata shape (mirrors Slack's `metadata` field). */
export interface SlackMessageMetadata {
  readonly event_type: string
  readonly event_payload: Record<string, string>
}

export function isLangfuseEnabled(): boolean {
  return Boolean(env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY)
}

let spanProcessor: LangfuseSpanProcessor | undefined
let client: LangfuseClient | undefined
let telemetryInitialized = false

/**
 * Register the Langfuse OpenTelemetry span processor once per runtime.
 *
 * Registers the tracer provider both globally (so AI SDK `telemetry` spans are
 * captured) and as the Langfuse tracing provider (so `startActiveObservation`
 * keeps working even if another library already claimed the OTel global).
 * Safe to call from any code path; no-ops when Langfuse is not configured.
 */
export function ensureLangfuseTelemetry(): void {
  if (telemetryInitialized || !env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) {
    return
  }
  telemetryInitialized = true

  spanProcessor = new LangfuseSpanProcessor({
    publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY,
    ...(env.LANGFUSE_BASE_URL ? { baseUrl: env.LANGFUSE_BASE_URL } : {}),
  })
  const provider = new NodeTracerProvider({ spanProcessors: [spanProcessor] })
  provider.register()
  setLangfuseTracerProvider(provider)
}

function getLangfuseClient(): LangfuseClient {
  if (!client) {
    if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) {
      throw new Error("Langfuse client requested without LANGFUSE_PUBLIC_KEY/LANGFUSE_SECRET_KEY")
    }
    client = new LangfuseClient({
      publicKey: env.LANGFUSE_PUBLIC_KEY,
      secretKey: env.LANGFUSE_SECRET_KEY,
      ...(env.LANGFUSE_BASE_URL ? { baseUrl: env.LANGFUSE_BASE_URL } : {}),
    })
  }
  return client
}

/**
 * Flush buffered spans and scores. Serverless functions can be frozen right
 * after a turn completes, so callers flush at the end of every traced unit of
 * work instead of relying on the background flush interval. Best-effort:
 * observability must never fail the work it observes.
 */
export async function flushLangfuse(): Promise<void> {
  try {
    await spanProcessor?.forceFlush()
    await client?.flush()
  } catch (error) {
    console.warn("Langfuse: flush failed", error)
  }
}

/**
 * Telemetry settings for a Vercel AI SDK call (`telemetry: aiTelemetry(...)`).
 *
 * `functionId` groups the generations in Langfuse (e.g. `quote-draft`), and
 * calling this also guarantees the OTel provider is registered before the AI
 * SDK looks it up. Returns `isEnabled: false` when Langfuse is unconfigured so
 * the SDK skips span creation entirely.
 */
export function aiTelemetry(functionId: string): {
  readonly isEnabled: boolean
  readonly functionId: string
} {
  ensureLangfuseTelemetry()
  return { isEnabled: isLangfuseEnabled(), functionId }
}

export interface LangfuseTraceOptions {
  /** Trace name, e.g. `slack-mention-turn` or `quote-draft-pipeline`. */
  readonly name: string
  /** End-user id (Slack user id for turns) enabling per-user analytics. */
  readonly userId?: string
  /** Conversation key grouping the trace with its thread siblings. */
  readonly sessionId?: string
  /** The work's input (inbound message text, drafting brief, …). */
  readonly input?: unknown
  /**
   * Filterable dimensions propagated to every span in the trace — workspace,
   * channel, request ids, surface. String values only, ≤200 chars each.
   */
  readonly metadata?: Record<string, string>
  /** Coarse categories for dashboard slicing, e.g. `["slack", "channel"]`. */
  readonly tags?: string[]
}

/**
 * Run a unit of agent work inside a Langfuse trace.
 *
 * Propagates `userId`/`sessionId`/metadata/tags onto every span created
 * within (AI SDK generations, eve subagent spans), records the input on the
 * trace, and flushes before returning so traces survive the serverless
 * freeze. When Langfuse is unconfigured this is a plain passthrough.
 */
export async function withLangfuseTrace<T>(
  options: LangfuseTraceOptions,
  fn: () => Promise<T>,
): Promise<T> {
  if (!isLangfuseEnabled()) {
    return fn()
  }
  ensureLangfuseTelemetry()

  try {
    return await propagateAttributes(
      {
        ...(options.userId ? { userId: options.userId } : {}),
        ...(options.sessionId ? { sessionId: options.sessionId } : {}),
        ...(options.metadata ? { metadata: options.metadata } : {}),
        ...(options.tags ? { tags: options.tags } : {}),
      },
      () =>
        startActiveObservation(options.name, async (span) => {
          span.update({ input: options.input })
          return await fn()
        }),
    )
  } finally {
    await flushLangfuse()
  }
}

/**
 * Run a non-LLM step as a named child span of the active trace (e.g. an eve
 * subagent invocation, whose LLM work runs in the eve runtime and is not
 * observable from this process). Passthrough when Langfuse is unconfigured.
 */
export async function withLangfuseSpan<T>(
  options: { readonly name: string; readonly input?: unknown },
  fn: () => Promise<T>,
): Promise<T> {
  if (!isLangfuseEnabled()) {
    return fn()
  }
  ensureLangfuseTelemetry()

  return startActiveObservation(options.name, async (span) => {
    span.update({ input: options.input })
    const result = await fn()
    span.update({ output: result })
    return result
  })
}

/**
 * Link an outgoing client-facing reply to the active trace.
 *
 * Records the reply text as the trace's output and returns Slack message
 * metadata carrying the trace id, for the caller to attach to
 * `chat.postMessage` / `chat.update`. Returns `undefined` (attach nothing)
 * when Langfuse is unconfigured or no trace is active — e.g. replies posted
 * from flows we don't trace.
 */
export function clientReplyTraceMetadata(replyText: string): SlackMessageMetadata | undefined {
  if (!isLangfuseEnabled()) {
    return undefined
  }
  const traceId = getActiveTraceId()
  if (!traceId) {
    return undefined
  }
  setActiveTraceIO({ output: replyText })
  return {
    event_type: LANGFUSE_SLACK_METADATA_EVENT_TYPE,
    event_payload: { trace_id: traceId },
  }
}

/**
 * Pull the Langfuse trace id back out of a Slack message's metadata, as echoed
 * in a `block_actions` payload. Returns `undefined` for messages posted
 * without trace metadata (pre-Langfuse messages, untraced flows).
 */
export function extractLangfuseTraceId(
  metadata:
    | {
        readonly event_type?: string | undefined
        readonly event_payload?: Record<string, unknown> | undefined
      }
    | null
    | undefined,
): string | undefined {
  if (!metadata || metadata.event_type !== LANGFUSE_SLACK_METADATA_EVENT_TYPE) {
    return undefined
  }
  const traceId = metadata.event_payload?.["trace_id"]
  return typeof traceId === "string" && traceId.length > 0 ? traceId : undefined
}

export interface UserFeedbackScoreInput {
  /** Langfuse trace id the scored reply belongs to. */
  readonly traceId: string
  readonly value: "positive" | "negative"
  /** Slack user id of the person who clicked, kept for score forensics. */
  readonly slackUserId: string
  readonly channelId: string
  /** Slack `ts` of the scored reply message. */
  readonly messageTs: string
}

/**
 * Record a Slack 👍/👎 click as a `user-thumbs` BOOLEAN score on the trace
 * that produced the reply. Flushes immediately: feedback arrives in its own
 * short-lived interactivity invocation, so deferring the flush loses the score.
 */
export async function recordUserFeedbackScore(input: UserFeedbackScoreInput): Promise<void> {
  if (!isLangfuseEnabled()) {
    return
  }

  const langfuse = getLangfuseClient()
  langfuse.score.create({
    traceId: input.traceId,
    name: USER_FEEDBACK_SCORE_NAME,
    value: input.value === "positive" ? 1 : 0,
    dataType: "BOOLEAN",
    comment: `Slack ${input.value === "positive" ? "👍" : "👎"} from user ${input.slackUserId}`,
    metadata: {
      slackChannelId: input.channelId,
      slackMessageTs: input.messageTs,
      slackUserId: input.slackUserId,
    },
  })
  await langfuse.flush()
}
