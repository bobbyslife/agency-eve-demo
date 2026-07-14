/**
 * Slack review interactivity planner.
 *
 * Receives Block Kit interactivity payloads from the Propaganda Workspace and
 * turns them into a side-effect-free {@link InteractivityPlan} the route can
 * execute. There are two payload shapes:
 *
 *   - `block_actions` — a review button was clicked. Approve and Request Edits
 *     open a modal to collect their one free-text field; Send Back has no input
 *     and runs immediately.
 *   - `view_submission` — a review modal was submitted. The field is read from
 *     the modal state and the resolved {@link ReviewAction} runs.
 *
 * Keeping this a pure planner (no Slack calls, no DB writes) lets the route stay
 * a thin adapter and keeps the branching unit-testable with in-memory fakes.
 */

import type { View } from "@slack/types"
import { z } from "zod"
import { findClientNameByRequestId } from "../clients/lookup"
import { extractLangfuseTraceId } from "../observability/langfuse"
import { getQuoteById } from "../quote/store"
import { handleReviewAction, type ReviewAction } from "../review/actions"
import { findRequestByReviewThread } from "../review/store"
import { ValidationError } from "../shared/errors"
import type { Quote, QuoteId, RequestId } from "../shared/types"
import { QuoteId as makeQuoteId } from "../shared/types"
import { FEEDBACK_BUTTONS_ACTION_ID } from "../slack/messenger"
import { VIEW_QUOTE_ACTION } from "../slack/quote-formatter"
import {
  APPROVE_MODAL_CALLBACK,
  buildApproveModal,
  buildInternalNoteModal,
  buildRequestEditsModal,
  decodeModalContext,
  EDIT_INSTRUCTIONS_ACTION,
  EDIT_INSTRUCTIONS_BLOCK,
  INTERNAL_NOTE_ACTION,
  INTERNAL_NOTE_BLOCK,
  INTERNAL_NOTE_MODAL_CALLBACK,
  REQUEST_EDITS_MODAL_CALLBACK,
  type ReviewModalContext,
} from "../slack/review-modal"

const textInputStateSchema = z.object({
  type: z.literal("plain_text_input"),
  // Slack sends `value: null` (not absent) for an empty optional input, so
  // accept null as well as undefined; `readInput` coalesces both to "".
  value: z.string().nullish(),
})

const stateSchema = z
  .object({
    values: z.record(z.record(textInputStateSchema)).default({}),
  })
  .default({ values: {} })

const blockActionsPayloadSchema = z.object({
  type: z.literal("block_actions"),
  trigger_id: z.string(),
  user: z.object({ id: z.string() }),
  // Slack includes `team` on every block_actions payload; it scopes the
  // `/quote` PDF delivery to the clicking workspace's install token.
  team: z.object({ id: z.string() }).nullish(),
  channel: z.object({ id: z.string() }),
  // Present for buttons on real messages (review actions). A button clicked in an
  // ephemeral message (the `/quote` picker) carries no top-level `message`, so it
  // is optional and the review branches guard on it. `metadata` echoes back the
  // message metadata we attach when posting client-facing replies — it carries
  // the Langfuse trace id that feedback clicks are scored against.
  message: z
    .object({
      ts: z.string(),
      metadata: z
        .object({
          event_type: z.string(),
          event_payload: z.record(z.unknown()).optional(),
        })
        .nullish(),
    })
    .optional(),
  actions: z.array(
    z.object({
      action_id: z.string(),
      value: z.string().optional(),
    }),
  ),
})

const feedbackValueSchema = z.enum(["positive", "negative"])

const viewSubmissionPayloadSchema = z.object({
  type: z.literal("view_submission"),
  user: z.object({ id: z.string() }),
  view: z.object({
    callback_id: z.string(),
    private_metadata: z.string(),
    state: stateSchema,
  }),
})

const interactivityPayloadSchema = z.discriminatedUnion("type", [
  blockActionsPayloadSchema,
  viewSubmissionPayloadSchema,
])

export type BlockActionsPayload = z.infer<typeof blockActionsPayloadSchema>
export type ViewSubmissionPayload = z.infer<typeof viewSubmissionPayloadSchema>
export type InteractivityPayload = z.infer<typeof interactivityPayloadSchema>
export type FeedbackValue = z.infer<typeof feedbackValueSchema>

export interface FeedbackAction {
  readonly channelId: string
  readonly messageTs: string
  readonly userId: string
  readonly value: FeedbackValue
  /**
   * Langfuse trace id of the reply being rated, read from the message's echoed
   * metadata. Absent on messages posted before tracing or from untraced flows.
   */
  readonly traceId?: string | undefined
}

type ViewState = ViewSubmissionPayload["view"]["state"]

/** A side-effect-free description of what the route should do with a payload. */
export type InteractivityPlan =
  | { readonly kind: "open_modal"; readonly triggerId: string; readonly view: View }
  | { readonly kind: "run_action"; readonly action: ReviewAction }
  | { readonly kind: "record_feedback"; readonly feedback: FeedbackAction }
  // PDF delivery is retired — the `/quote` button is now a URL link to the
  // public Quote page, which the browser opens directly. The old `send_quote_pdf`
  // plan (which routed to `deliverQuotePdf`) is no longer produced:
  // | {
  //     readonly kind: "send_quote_pdf"
  //     readonly quoteId: QuoteId
  //     readonly channelId: string
  //     readonly teamId: string
  //     readonly actor: string
  //   }
  | { readonly kind: "ignore"; readonly reason: string }

export interface ReviewInteractivityDeps {
  readonly findRequestByReviewThread: (
    channelId: string,
    threadId: string,
  ) => Promise<RequestId | undefined>
  /** Human-readable name of the Client that owns the Request, for modal prompts. */
  readonly resolveClientName: (requestId: RequestId) => Promise<string>
  readonly getQuoteById: (quoteId: QuoteId) => Promise<Quote>
  readonly handleReviewAction: (action: ReviewAction) => Promise<{ readonly status: string }>
}

const defaultResolveClientName = async (requestId: RequestId): Promise<string> => {
  const name = await findClientNameByRequestId(requestId)
  return name ?? "the client"
}

const defaultDeps: ReviewInteractivityDeps = {
  findRequestByReviewThread,
  resolveClientName: defaultResolveClientName,
  getQuoteById,
  handleReviewAction: (action) => handleReviewAction(action),
}

function readInput(values: ViewState["values"], blockId: string, actionId: string): string {
  return values[blockId]?.[actionId]?.value ?? ""
}

function parseQuoteId(value: string | undefined): QuoteId {
  if (!value) {
    throw new ValidationError("value", "Quote action is missing a quote id")
  }
  return makeQuoteId(value)
}

async function planBlockActions(
  payload: BlockActionsPayload,
  deps: ReviewInteractivityDeps,
): Promise<InteractivityPlan> {
  const action = payload.actions[0]
  if (!action) {
    throw new ValidationError("actions", "No action found in payload")
  }

  // The `/quote` "View quote" button is a URL link button: clicking it opens the
  // public Quote page in the browser. Slack still posts the interaction to us, so
  // acknowledge it and do nothing server-side (no PDF to deliver). It can be
  // clicked from any channel, including an ephemeral picker with no `message`, so
  // resolve it before the review-thread lookup.
  if (action.action_id === VIEW_QUOTE_ACTION) {
    return { kind: "ignore", reason: "view_quote link button — opened client-side" }
  }

  if (action.action_id === FEEDBACK_BUTTONS_ACTION_ID) {
    if (!payload.message) {
      throw new ValidationError("message", "Feedback action payload is missing its message")
    }
    const parsedValue = feedbackValueSchema.safeParse(action.value)
    if (!parsedValue.success) {
      throw new ValidationError("value", "Feedback action value must be positive or negative")
    }
    return {
      kind: "record_feedback",
      feedback: {
        channelId: payload.channel.id,
        messageTs: payload.message.ts,
        userId: payload.user.id,
        value: parsedValue.data,
        traceId: extractLangfuseTraceId(payload.message.metadata),
      },
    }
  }

  // Every other block action lives on a posted review message.
  if (!payload.message) {
    throw new ValidationError("message", "Review action payload is missing its message")
  }

  const requestId = await deps.findRequestByReviewThread(payload.channel.id, payload.message.ts)
  if (!requestId) {
    throw new ValidationError("reviewThread", "No Request found for this review thread")
  }

  const reviewThread = {
    channelId: payload.channel.id,
    threadId: payload.message.ts,
    messageId: payload.message.ts,
  }

  switch (action.action_id) {
    case "approve": {
      const ctx: ReviewModalContext = {
        requestId,
        quoteId: parseQuoteId(action.value),
        ...reviewThread,
        actor: payload.user.id,
      }
      const clientName = await deps.resolveClientName(requestId)
      return {
        kind: "open_modal",
        triggerId: payload.trigger_id,
        view: buildApproveModal(ctx, clientName),
      }
    }

    case "internal_note": {
      const quoteId = parseQuoteId(action.value)
      const quote = await deps.getQuoteById(quoteId)
      const ctx: ReviewModalContext = {
        requestId,
        quoteId,
        ...reviewThread,
        actor: payload.user.id,
      }
      return {
        kind: "open_modal",
        triggerId: payload.trigger_id,
        view: buildInternalNoteModal(ctx, quote.internalNote ?? undefined),
      }
    }

    case "request_edits": {
      const ctx: ReviewModalContext = {
        requestId,
        quoteId: parseQuoteId(action.value),
        ...reviewThread,
        actor: payload.user.id,
      }
      return {
        kind: "open_modal",
        triggerId: payload.trigger_id,
        view: buildRequestEditsModal(ctx),
      }
    }

    case "send_back":
      return {
        kind: "run_action",
        action: {
          kind: "sendBack",
          actor: payload.user.id,
          requestId,
          reviewThread,
        },
      }

    default:
      throw new ValidationError("action_id", `Unknown review action: ${action.action_id}`)
  }
}

function planViewSubmission(payload: ViewSubmissionPayload): InteractivityPlan {
  const ctx = decodeModalContext(payload.view.private_metadata)
  const reviewThread = {
    channelId: ctx.channelId,
    threadId: ctx.threadId,
    messageId: ctx.messageId,
  }
  const actor = payload.user.id
  const requestId = ctx.requestId as RequestId
  const quoteId = makeQuoteId(ctx.quoteId)
  const values = payload.view.state.values

  switch (payload.view.callback_id) {
    case APPROVE_MODAL_CALLBACK:
      return {
        kind: "run_action",
        action: {
          kind: "approve",
          actor,
          requestId,
          quoteId,
          reviewThread,
        },
      }

    case INTERNAL_NOTE_MODAL_CALLBACK:
      return {
        kind: "run_action",
        action: {
          kind: "addInternalNote",
          actor,
          requestId,
          quoteId,
          note: readInput(values, INTERNAL_NOTE_BLOCK, INTERNAL_NOTE_ACTION),
          reviewThread,
        },
      }

    case REQUEST_EDITS_MODAL_CALLBACK:
      return {
        kind: "run_action",
        action: {
          kind: "requestEdits",
          actor,
          requestId,
          quoteId,
          instructions: readInput(values, EDIT_INSTRUCTIONS_BLOCK, EDIT_INSTRUCTIONS_ACTION),
          reviewThread,
        },
      }

    default:
      return { kind: "ignore", reason: `Unknown modal callback: ${payload.view.callback_id}` }
  }
}

/**
 * Parse a raw interactivity payload and decide what to do with it. Pure: it
 * performs read-only lookups (resolving the Request from the thread) but never
 * opens modals or runs review actions itself — the route does that.
 */
export async function planInteractivity(
  raw: unknown,
  deps: ReviewInteractivityDeps = defaultDeps,
): Promise<InteractivityPlan> {
  const payload = interactivityPayloadSchema.parse(raw)

  if (payload.type === "view_submission") {
    return planViewSubmission(payload)
  }

  return planBlockActions(payload, deps)
}

/** Expose the default dependency wiring for the route to run a planned action. */
export function getDefaultInteractivityDeps(): ReviewInteractivityDeps {
  return defaultDeps
}
