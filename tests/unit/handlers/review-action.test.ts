import { describe, expect, it, vi } from "vitest"
import {
  type InteractivityPayload,
  planInteractivity,
  type ReviewInteractivityDeps,
} from "../../../src/handlers/review-action"
import { QuoteId, RequestId } from "../../../src/shared/types"
import {
  APPROVE_MODAL_CALLBACK,
  EDIT_INSTRUCTIONS_ACTION,
  EDIT_INSTRUCTIONS_BLOCK,
  encodeModalContext,
  INTERNAL_NOTE_ACTION,
  INTERNAL_NOTE_BLOCK,
  INTERNAL_NOTE_MODAL_CALLBACK,
  REQUEST_EDITS_MODAL_CALLBACK,
  type ReviewModalContext,
} from "../../../src/slack/review-modal"

function makeDeps(overrides: Partial<ReviewInteractivityDeps> = {}): ReviewInteractivityDeps {
  return {
    findRequestByReviewThread: vi.fn().mockResolvedValue(RequestId("req-1")),
    resolveClientName: vi.fn().mockResolvedValue("Acme Co"),
    getQuoteById: vi.fn().mockResolvedValue({ internalNote: "Existing note" }),
    handleReviewAction: vi.fn().mockResolvedValue({ status: "ok" }),
    ...overrides,
  }
}

function blockAction(actionId: string): InteractivityPayload {
  return {
    type: "block_actions",
    trigger_id: "trigger-1",
    user: { id: "U-ADMIN" },
    channel: { id: "C-REVIEW" },
    message: { ts: "1234.5678" },
    actions: [{ action_id: actionId, value: "quote-1" }],
  }
}

function modalContext(): ReviewModalContext {
  return {
    requestId: "req-1",
    quoteId: "quote-1",
    channelId: "C-REVIEW",
    threadId: "1234.5678",
    messageId: "1234.5678",
    actor: "U-ADMIN",
  }
}

describe("planInteractivity — block_actions", () => {
  it("opens the Approve modal naming the client", async () => {
    const deps = makeDeps()
    const plan = await planInteractivity(blockAction("approve"), deps)

    expect(plan.kind).toBe("open_modal")
    if (plan.kind === "open_modal") {
      expect(plan.triggerId).toBe("trigger-1")
      expect(plan.view.callback_id).toBe(APPROVE_MODAL_CALLBACK)
      // Prompt names the client, not the opaque quote id.
      expect(JSON.stringify(plan.view)).toContain("Acme Co")
    }
    expect(deps.resolveClientName).toHaveBeenCalledWith(RequestId("req-1"))
  })

  it("opens the Request Edits modal", async () => {
    const plan = await planInteractivity(blockAction("request_edits"), makeDeps())

    expect(plan.kind).toBe("open_modal")
    if (plan.kind === "open_modal") {
      expect(plan.view.callback_id).toBe(REQUEST_EDITS_MODAL_CALLBACK)
    }
  })

  it("opens the Internal note modal", async () => {
    const deps = makeDeps({
      getQuoteById: vi.fn().mockResolvedValue({ internalNote: "Existing note" }),
    })
    const plan = await planInteractivity(blockAction("internal_note"), deps)

    expect(plan.kind).toBe("open_modal")
    if (plan.kind === "open_modal") {
      expect(plan.view.callback_id).toBe(INTERNAL_NOTE_MODAL_CALLBACK)
      const input = plan.view.blocks?.find(
        (b) => b.type === "input" && b.block_id === INTERNAL_NOTE_BLOCK,
      ) as { element: { initial_value?: string } } | undefined
      expect(input?.element.initial_value).toBe("Existing note")
    }
    expect(deps.getQuoteById).toHaveBeenCalledWith(QuoteId("quote-1"))
  })

  it("runs send_back directly without a modal", async () => {
    const plan = await planInteractivity(blockAction("send_back"), makeDeps())

    expect(plan.kind).toBe("run_action")
    if (plan.kind === "run_action") {
      expect(plan.action.kind).toBe("sendBack")
      expect(plan.action.requestId).toBe(RequestId("req-1"))
    }
  })

  it("throws when the review thread is not mapped to a Request", async () => {
    const deps = makeDeps({ findRequestByReviewThread: vi.fn().mockResolvedValue(undefined) })

    await expect(planInteractivity(blockAction("approve"), deps)).rejects.toThrow(
      "No Request found for this review thread",
    )
  })
})

describe("planInteractivity — view quote link button", () => {
  it("acks the picker's view_quote button without touching the review-thread map", async () => {
    const findRequestByReviewThread = vi.fn()
    const deps = makeDeps({ findRequestByReviewThread })
    const payload: InteractivityPayload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      team: { id: "T-CLIENT" },
      channel: { id: "C-CLIENT" },
      message: { ts: "1234.5678" },
      actions: [{ action_id: "view_quote", value: "quote-9" }],
    }

    const plan = await planInteractivity(payload, deps)

    // The URL button is opened client-side; the planner only ignores (acks) it.
    expect(plan.kind).toBe("ignore")
    // It is not a review action — never resolve a review thread.
    expect(findRequestByReviewThread).not.toHaveBeenCalled()
  })

  it("acks a click from an ephemeral picker that carries no message", async () => {
    // A button in an ephemeral slash-command reply has no top-level `message`.
    const payload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      team: { id: "T-CLIENT" },
      channel: { id: "C-CLIENT" },
      actions: [{ action_id: "view_quote", value: "quote-9" }],
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("ignore")
  })
})

describe("planInteractivity — feedback buttons", () => {
  it("routes positive feedback without touching the review-thread map", async () => {
    const findRequestByReviewThread = vi.fn()
    const deps = makeDeps({ findRequestByReviewThread })
    const payload: InteractivityPayload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      team: { id: "T-CLIENT" },
      channel: { id: "C-CLIENT" },
      message: { ts: "1710000000.000100" },
      actions: [{ action_id: "feedback_buttons", value: "positive" }],
    }

    const plan = await planInteractivity(payload, deps)

    expect(plan).toEqual({
      kind: "record_feedback",
      feedback: {
        channelId: "C-CLIENT",
        messageTs: "1710000000.000100",
        userId: "U-CLIENT",
        value: "positive",
      },
    })
    expect(findRequestByReviewThread).not.toHaveBeenCalled()
  })

  it("routes negative feedback", async () => {
    const payload: InteractivityPayload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      channel: { id: "C-CLIENT" },
      message: { ts: "1710000000.000200" },
      actions: [{ action_id: "feedback_buttons", value: "negative" }],
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("record_feedback")
    if (plan.kind === "record_feedback") {
      expect(plan.feedback.value).toBe("negative")
    }
  })

  it("carries the Langfuse trace id from the message's echoed metadata", async () => {
    const payload: InteractivityPayload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      channel: { id: "C-CLIENT" },
      message: {
        ts: "1710000000.000300",
        metadata: {
          event_type: "agency_langfuse_trace",
          event_payload: { trace_id: "trace-abc-123" },
        },
      },
      actions: [{ action_id: "feedback_buttons", value: "positive" }],
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("record_feedback")
    if (plan.kind === "record_feedback") {
      expect(plan.feedback.traceId).toBe("trace-abc-123")
    }
  })

  it("leaves traceId unset for foreign or missing message metadata", async () => {
    const payload: InteractivityPayload = {
      type: "block_actions",
      trigger_id: "trigger-1",
      user: { id: "U-CLIENT" },
      channel: { id: "C-CLIENT" },
      message: {
        ts: "1710000000.000400",
        metadata: { event_type: "some_other_app_event", event_payload: { foo: "bar" } },
      },
      actions: [{ action_id: "feedback_buttons", value: "negative" }],
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("record_feedback")
    if (plan.kind === "record_feedback") {
      expect(plan.feedback.traceId).toBeUndefined()
    }
  })
})

describe("planInteractivity — view_submission", () => {
  it("resolves an approve action from the modal metadata (no input needed)", async () => {
    const payload: InteractivityPayload = {
      type: "view_submission",
      user: { id: "U-ADMIN" },
      view: {
        callback_id: APPROVE_MODAL_CALLBACK,
        private_metadata: encodeModalContext(modalContext()),
        state: { values: {} },
      },
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("run_action")
    if (plan.kind === "run_action" && plan.action.kind === "approve") {
      expect(plan.action.requestId).toBe(RequestId("req-1"))
      expect(plan.action.actor).toBe("U-ADMIN")
    }
  })

  it("resolves an internal note action from the modal state and metadata", async () => {
    const payload: InteractivityPayload = {
      type: "view_submission",
      user: { id: "U-ADMIN" },
      view: {
        callback_id: INTERNAL_NOTE_MODAL_CALLBACK,
        private_metadata: encodeModalContext(modalContext()),
        state: {
          values: {
            [INTERNAL_NOTE_BLOCK]: {
              [INTERNAL_NOTE_ACTION]: {
                type: "plain_text_input",
                value: "Greenlit on the call",
              },
            },
          },
        },
      },
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("run_action")
    if (plan.kind === "run_action" && plan.action.kind === "addInternalNote") {
      expect(plan.action.note).toBe("Greenlit on the call")
      expect(plan.action.requestId).toBe(RequestId("req-1"))
      expect(plan.action.actor).toBe("U-ADMIN")
    }
  })

  it("treats a null input value (empty Slack field) as an empty string", async () => {
    // Slack sends `value: null` for an empty optional plain_text_input; the
    // schema must accept it rather than crash with a ZodError.
    const payload = {
      type: "view_submission",
      user: { id: "U-ADMIN" },
      view: {
        callback_id: INTERNAL_NOTE_MODAL_CALLBACK,
        private_metadata: encodeModalContext(modalContext()),
        state: {
          values: {
            [INTERNAL_NOTE_BLOCK]: {
              [INTERNAL_NOTE_ACTION]: {
                type: "plain_text_input",
                value: null,
              },
            },
          },
        },
      },
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("run_action")
    if (plan.kind === "run_action" && plan.action.kind === "addInternalNote") {
      expect(plan.action.note).toBe("")
    }
  })

  it("resolves a request-edits action from the modal state and metadata", async () => {
    const payload: InteractivityPayload = {
      type: "view_submission",
      user: { id: "U-ADMIN" },
      view: {
        callback_id: REQUEST_EDITS_MODAL_CALLBACK,
        private_metadata: encodeModalContext(modalContext()),
        state: {
          values: {
            [EDIT_INSTRUCTIONS_BLOCK]: {
              [EDIT_INSTRUCTIONS_ACTION]: {
                type: "plain_text_input",
                value: "Increase scope",
              },
            },
          },
        },
      },
    }

    const plan = await planInteractivity(payload, makeDeps())

    expect(plan.kind).toBe("run_action")
    if (plan.kind === "run_action" && plan.action.kind === "requestEdits") {
      expect(plan.action.instructions).toBe("Increase scope")
    }
  })

  it("ignores an unknown modal callback", async () => {
    const payload: InteractivityPayload = {
      type: "view_submission",
      user: { id: "U-ADMIN" },
      view: {
        callback_id: "something_else",
        private_metadata: encodeModalContext(modalContext()),
        state: { values: {} },
      },
    }

    const plan = await planInteractivity(payload, makeDeps())
    expect(plan.kind).toBe("ignore")
  })
})
