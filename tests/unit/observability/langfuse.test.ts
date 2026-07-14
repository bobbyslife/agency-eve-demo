/**
 * Langfuse observability helpers.
 *
 * Tests run without LANGFUSE_* keys configured, so they primarily pin the
 * disabled-mode contract: every helper must be a safe no-op / passthrough so
 * the app works without a Langfuse project. Trace-id extraction is pure and
 * tested in both directions.
 */

import { describe, expect, it } from "vitest"
import {
  aiTelemetry,
  clientReplyTraceMetadata,
  extractLangfuseTraceId,
  isLangfuseEnabled,
  LANGFUSE_SLACK_METADATA_EVENT_TYPE,
  recordUserFeedbackScore,
  withLangfuseSpan,
  withLangfuseTrace,
} from "../../../src/observability/langfuse"

describe("extractLangfuseTraceId", () => {
  it("returns the trace id from our metadata event type", () => {
    expect(
      extractLangfuseTraceId({
        event_type: LANGFUSE_SLACK_METADATA_EVENT_TYPE,
        event_payload: { trace_id: "trace-1" },
      }),
    ).toBe("trace-1")
  })

  it("ignores metadata from other event types", () => {
    expect(
      extractLangfuseTraceId({
        event_type: "another_app_event",
        event_payload: { trace_id: "trace-1" },
      }),
    ).toBeUndefined()
  })

  it("ignores missing, empty, or non-string trace ids", () => {
    expect(extractLangfuseTraceId(undefined)).toBeUndefined()
    expect(extractLangfuseTraceId(null)).toBeUndefined()
    expect(
      extractLangfuseTraceId({ event_type: LANGFUSE_SLACK_METADATA_EVENT_TYPE }),
    ).toBeUndefined()
    expect(
      extractLangfuseTraceId({
        event_type: LANGFUSE_SLACK_METADATA_EVENT_TYPE,
        event_payload: { trace_id: "" },
      }),
    ).toBeUndefined()
    expect(
      extractLangfuseTraceId({
        event_type: LANGFUSE_SLACK_METADATA_EVENT_TYPE,
        event_payload: { trace_id: 42 },
      }),
    ).toBeUndefined()
  })
})

describe("disabled mode (no LANGFUSE_* keys)", () => {
  it("reports disabled without keys", () => {
    expect(isLangfuseEnabled()).toBe(false)
  })

  it("aiTelemetry disables AI SDK span creation", () => {
    expect(aiTelemetry("quote-draft")).toEqual({ isEnabled: false, functionId: "quote-draft" })
  })

  it("clientReplyTraceMetadata attaches nothing", () => {
    expect(clientReplyTraceMetadata("hello")).toBeUndefined()
  })

  it("withLangfuseTrace and withLangfuseSpan pass through", async () => {
    const traced = await withLangfuseTrace(
      { name: "slack-dm-turn", userId: "U-1", sessionId: "C-1:171", input: "hi" },
      async () => "reply",
    )
    expect(traced).toBe("reply")

    const spanned = await withLangfuseSpan({ name: "eve-subagent:x", input: {} }, async () => 7)
    expect(spanned).toBe(7)
  })

  it("recordUserFeedbackScore is a no-op", async () => {
    await expect(
      recordUserFeedbackScore({
        traceId: "trace-1",
        value: "positive",
        slackUserId: "U-1",
        channelId: "C-1",
        messageTs: "171.1",
      }),
    ).resolves.toBeUndefined()
  })
})
