import { describe, expect, it, vi } from "vitest"
import {
  type ClientFollowUpDeps,
  type ClientFollowUpInput,
  routeClientFollowUp,
} from "../../../src/client-messenger/followup"
import type { Request, SlackDomainEvent } from "../../../src/shared/types"
import { ClientId, RequestId, WorkspaceId } from "../../../src/shared/types"

const REQUEST_ID = RequestId("req-1")

function makeRequest(status: Request["status"] = "SentToClient"): Request {
  return {
    id: REQUEST_ID,
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    status,
    context: {},
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeEvent(overrides: Partial<SlackDomainEvent> = {}): SlackDomainEvent {
  return {
    kind: "slack.thread.reply",
    workspaceId: WorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    messageId: "M-123",
    userId: "U-123",
    text: "What happens next?",
    timestamp: "1234567890.0001",
    ...overrides,
  }
}

function makeInput(overrides: Partial<ClientFollowUpInput> = {}): ClientFollowUpInput {
  return {
    event: makeEvent(),
    request: makeRequest(),
    clientId: ClientId("client-1"),
    ...overrides,
  }
}

function makeDeps(overrides: Partial<ClientFollowUpDeps> = {}): ClientFollowUpDeps {
  return {
    sendThreadReply: vi.fn().mockResolvedValue({ ok: true, messageId: "M-123" }),
    runClientResponse: vi.fn().mockResolvedValue({
      kind: "respond",
      text: "We'll be in touch within two business days.",
    }),
    runIntake: vi.fn().mockResolvedValue({ status: "Clarifying" }),
    transition: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("routeClientFollowUp", () => {
  it("routes SentToClient replies to the Client Response Agent and sends its response", async () => {
    const deps = makeDeps()

    await routeClientFollowUp(makeInput(), deps)

    expect(deps.runClientResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        event: makeEvent(),
        request: makeRequest(),
        clientId: ClientId("client-1"),
      }),
    )
    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      makeEvent(),
      "We'll be in touch within two business days.",
    )
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.transition).not.toHaveBeenCalled()
  })

  it("hands off to Intake Agent when the response agent signals a routeToIntake", async () => {
    const deps = makeDeps({
      runClientResponse: vi.fn().mockResolvedValue({
        kind: "routeToIntake",
        reason: "Client asked for a scope change",
      }),
    })

    await routeClientFollowUp(makeInput(), deps)

    expect(deps.sendThreadReply).toHaveBeenCalledWith(
      makeEvent(),
      "I'll route this back to our intake team so they can follow up properly.",
    )
    expect(deps.transition).toHaveBeenCalledWith({
      requestId: REQUEST_ID,
      from: "SentToClient",
      to: "NeedsClientInfo",
      actor: "U-123",
      note: "Client follow-up routed back to intake: Client asked for a scope change",
    })
    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({ status: "NeedsClientInfo" }),
        clientId: ClientId("client-1"),
      }),
    )
  })

  it("routes NeedsClientInfo replies to the Intake Agent", async () => {
    const deps = makeDeps()

    await routeClientFollowUp(makeInput({ request: makeRequest("NeedsClientInfo") }), deps)

    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        event: makeEvent(),
        request: makeRequest("NeedsClientInfo"),
        clientId: ClientId("client-1"),
      }),
    )
    expect(deps.runClientResponse).not.toHaveBeenCalled()
    expect(deps.sendThreadReply).not.toHaveBeenCalled()
  })

  it("routes Clarifying replies to the Intake Agent", async () => {
    const deps = makeDeps()

    await routeClientFollowUp(makeInput({ request: makeRequest("Clarifying") }), deps)

    expect(deps.runIntake).toHaveBeenCalled()
    expect(deps.runClientResponse).not.toHaveBeenCalled()
  })

  it("does not transition if the Request is already NeedsClientInfo during handoff", async () => {
    const deps = makeDeps({
      runClientResponse: vi.fn().mockResolvedValue({
        kind: "routeToIntake",
        reason: "Missing information",
      }),
    })

    await routeClientFollowUp(makeInput({ request: makeRequest("NeedsClientInfo") }), deps)

    expect(deps.transition).not.toHaveBeenCalled()
    expect(deps.runIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({ status: "NeedsClientInfo" }),
      }),
    )
  })

  it("is a no-op for statuses that should not receive client replies", async () => {
    const deps = makeDeps()

    await routeClientFollowUp(makeInput({ request: makeRequest("Closed") }), deps)

    expect(deps.runClientResponse).not.toHaveBeenCalled()
    expect(deps.runIntake).not.toHaveBeenCalled()
    expect(deps.sendThreadReply).not.toHaveBeenCalled()
    expect(deps.transition).not.toHaveBeenCalled()
  })
})
