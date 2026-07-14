/**
 * Client Messenger — follow-up routing.
 *
 * Routes client replies that arrive after the approved next-step message has
 * been sent. Replies in a `SentToClient` thread are handled by the Client
 * Response Agent; replies in `NeedsClientInfo` are handed back to the Intake
 * Agent so intake can reopen cleanly.
 */

import {
  type ClientResponseInput,
  type ClientResponseResult,
  runClientResponse as defaultRunClientResponse,
} from "../agents/client-response-agent"
import type { RunIntakeInput } from "../intake/agent"
import { runIntake as defaultRunIntake } from "../intake/agent"
import { transition as defaultTransition } from "../lifecycle/manager"
import type { ClientId, Request, SlackDomainEvent } from "../shared/types"
import type { SlackPostResult } from "../slack/messenger"
import { sendThreadReply as defaultSendThreadReply } from "../slack/messenger"

export interface ClientFollowUpInput {
  readonly event: SlackDomainEvent
  readonly request: Request
  readonly clientId: ClientId
}

export interface ClientFollowUpDeps {
  readonly sendThreadReply: (event: SlackDomainEvent, text: string) => Promise<SlackPostResult>
  readonly runClientResponse: (input: ClientResponseInput) => Promise<ClientResponseResult>
  readonly runIntake: (input: RunIntakeInput) => Promise<unknown>
  readonly transition: (input: {
    readonly requestId: Request["id"]
    readonly from: Request["status"]
    readonly to: Request["status"]
    readonly actor: string
    readonly note?: string
  }) => Promise<void>
}

const INTAKE_STATUSES: readonly Request["status"][] = [
  "Mentioned",
  "Clarifying",
  "Researching",
  "NeedsClientInfo",
]

const defaultDeps: ClientFollowUpDeps = {
  sendThreadReply: defaultSendThreadReply,
  runClientResponse: defaultRunClientResponse,
  runIntake: defaultRunIntake,
  transition: defaultTransition,
}

/**
 * Route a client follow-up to the right agent.
 *
 * - `SentToClient` → Client Response Agent (bounded answer from approved message).
 * - Intake statuses (`NeedsClientInfo`, etc.) → Intake Agent.
 * - All other statuses are ignored; the handler should not route here.
 */
export async function routeClientFollowUp(
  input: ClientFollowUpInput,
  overrides: Partial<ClientFollowUpDeps> = {},
): Promise<void> {
  const deps: ClientFollowUpDeps = { ...defaultDeps, ...overrides }
  const { event, request, clientId } = input

  if (request.status === "SentToClient") {
    const result = await deps.runClientResponse({ event, request, clientId })

    if (result.kind === "routeToIntake") {
      await handOffToIntake(input, result.reason, deps)
      return
    }

    await deps.sendThreadReply(event, result.text)
    return
  }

  if (INTAKE_STATUSES.includes(request.status)) {
    await deps.runIntake({ event, request, clientId })
    return
  }

  // No-op for statuses that should not receive client replies (e.g., Closed).
}

async function handOffToIntake(
  input: ClientFollowUpInput,
  reason: string,
  deps: ClientFollowUpDeps,
): Promise<void> {
  const { event, request, clientId } = input

  await deps.sendThreadReply(
    event,
    "I'll route this back to our intake team so they can follow up properly.",
  )

  if (request.status !== "NeedsClientInfo") {
    await deps.transition({
      requestId: request.id,
      from: request.status,
      to: "NeedsClientInfo",
      actor: event.userId,
      note: `Client follow-up routed back to intake: ${reason}`,
    })
  }

  await deps.runIntake({ event, request: { ...request, status: "NeedsClientInfo" }, clientId })
}
