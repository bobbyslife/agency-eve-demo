/**
 * Slack modals for the internal review actions.
 *
 * Approve and Request Edits each need a free-text input from the Propaganda
 * Admin. Rather than embedding those inputs as permanent `input` blocks in the
 * posted review message (which clutters the thread and shows both fields for
 * every action), each button opens a focused modal that collects exactly the
 * one field its action needs.
 *
 * The Request → Quote → review-thread context the action needs on submit is
 * carried across the modal round-trip in `private_metadata`: the `block_actions`
 * payload resolves it once when opening the modal, and the `view_submission`
 * payload reads it back without re-querying Slack.
 */

import type { View } from "@slack/types"

/** Callback ids that discriminate which review modal was submitted. */
export const APPROVE_MODAL_CALLBACK = "review_approve_modal"
export const REQUEST_EDITS_MODAL_CALLBACK = "review_request_edits_modal"
export const INTERNAL_NOTE_MODAL_CALLBACK = "review_internal_note_modal"

/** Block/action ids for the modal inputs (shared decode keys). */
export const INTERNAL_NOTE_BLOCK = "internal_note_block"
export const INTERNAL_NOTE_ACTION = "internal_note"
export const EDIT_INSTRUCTIONS_BLOCK = "edit_instructions_block"
export const EDIT_INSTRUCTIONS_ACTION = "edit_instructions"

/**
 * Context threaded through the modal round-trip via `private_metadata`.
 *
 * Resolved when the button is clicked (we know the review thread and quote at
 * that point) and read back verbatim on submit, so the submit handler never has
 * to re-resolve the Request from the thread.
 */
export interface ReviewModalContext {
  readonly requestId: string
  readonly quoteId: string
  readonly channelId: string
  readonly threadId: string
  readonly messageId: string
  readonly actor: string
}

/** Encode the modal context as a `private_metadata` string (Slack caps it at 3000 chars). */
export function encodeModalContext(ctx: ReviewModalContext): string {
  return JSON.stringify(ctx)
}

/** Decode a `private_metadata` string back into a {@link ReviewModalContext}. */
export function decodeModalContext(raw: string): ReviewModalContext {
  const parsed = JSON.parse(raw) as Partial<ReviewModalContext>
  if (
    !parsed.requestId ||
    !parsed.quoteId ||
    !parsed.channelId ||
    !parsed.threadId ||
    !parsed.messageId ||
    !parsed.actor
  ) {
    throw new Error("Review modal metadata is missing required fields")
  }
  return parsed as ReviewModalContext
}

/**
 * Build the "Request Edits" modal: a single multiline instructions field that
 * the Quote Agent uses to regenerate the Quote.
 */
export function buildRequestEditsModal(ctx: ReviewModalContext): View {
  return {
    type: "modal",
    callback_id: REQUEST_EDITS_MODAL_CALLBACK,
    private_metadata: encodeModalContext(ctx),
    title: { type: "plain_text", text: "Request Edits" },
    submit: { type: "plain_text", text: "Request Edits" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `Tell the Quote Agent what to change on *${ctx.quoteId}*. It will regenerate the quote and repost it for review.`,
        },
      },
      {
        type: "input",
        block_id: EDIT_INSTRUCTIONS_BLOCK,
        label: { type: "plain_text", text: "Edit instructions" },
        element: {
          type: "plain_text_input",
          action_id: EDIT_INSTRUCTIONS_ACTION,
          multiline: true,
          placeholder: {
            type: "plain_text",
            text: "Adjust scope, price, or assumptions...",
          },
        },
      },
    ],
  }
}

/**
 * Build the "Approve" modal.
 *
 * Approving sends the client the standard next-step message with the quote page
 * link. The message is fixed copy, so this modal is a final-confirmation dialog
 * rather than a text editor. Internal notes live in their own modal, reachable
 * from the separate *Internal note* button on the review message.
 *
 * `clientName` is shown in the prompt so admins see whose request they are
 * approving instead of an opaque Quote id.
 */
export function buildApproveModal(ctx: ReviewModalContext, clientName: string): View {
  return {
    type: "modal",
    callback_id: APPROVE_MODAL_CALLBACK,
    private_metadata: encodeModalContext(ctx),
    title: { type: "plain_text", text: "Approve Quote" },
    submit: { type: "plain_text", text: "Approve & Send" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `Approving sends *${clientName}* the standard next-step message with the quote page link.`,
        },
      },
    ],
  }
}

/**
 * Build the "Internal note" modal.
 *
 * Internal notes are kept on the Quote for the Propaganda team's record and
 * are never sent to the client. This modal is opened from a dedicated button
 * on the review message, separate from the Approve flow.
 */
export function buildInternalNoteModal(
  ctx: ReviewModalContext,
  initialNote: string | undefined,
): View {
  return {
    type: "modal",
    callback_id: INTERNAL_NOTE_MODAL_CALLBACK,
    private_metadata: encodeModalContext(ctx),
    title: { type: "plain_text", text: initialNote ? "Edit internal note" : "Add internal note" },
    submit: { type: "plain_text", text: "Save note" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `Add an internal note to *${ctx.quoteId}*. This note is kept for the team's record and is never sent to the client.`,
        },
      },
      {
        type: "input",
        block_id: INTERNAL_NOTE_BLOCK,
        optional: true,
        label: { type: "plain_text", text: "Internal note" },
        element: {
          type: "plain_text_input",
          action_id: INTERNAL_NOTE_ACTION,
          multiline: true,
          initial_value: initialNote ?? "",
          placeholder: {
            type: "plain_text",
            text: "Kept on the record for the team — not sent to the client.",
          },
        },
      },
    ],
  }
}
