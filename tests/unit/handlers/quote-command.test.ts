import { describe, expect, it, vi } from "vitest"
import {
  handleQuoteCommand,
  type QuoteCommandDependencies,
} from "../../../src/handlers/quote-command"
import { WorkspaceId } from "../../../src/shared/types"
import { type QuoteListItem, VIEW_QUOTE_ACTION } from "../../../src/slack/quote-formatter"
import type { SlackSlashCommand } from "../../../src/slack/slash-command"

function makeCommand(overrides: Partial<SlackSlashCommand> = {}): SlackSlashCommand {
  return {
    command: "/quote",
    text: "",
    teamId: "T-CLIENT",
    userId: "U-MEMBER",
    channelId: "C-CLIENT",
    responseUrl: "https://hooks.slack.com/commands/response",
    triggerId: "trigger-1",
    ...overrides,
  }
}

function makeDeps(overrides: Partial<QuoteCommandDependencies> = {}): QuoteCommandDependencies {
  return {
    isConfiguredChannel: vi.fn().mockReturnValue(false),
    isAdmin: vi.fn().mockResolvedValue(false),
    resolveWorkspaceId: vi.fn().mockResolvedValue(WorkspaceId("ws-1")),
    listActiveQuotesForWorkspace: vi.fn().mockResolvedValue([]),
    listAllActiveQuotes: vi.fn().mockResolvedValue([]),
    ...overrides,
  }
}

function makeItem(overrides: Partial<QuoteListItem> = {}): QuoteListItem {
  return {
    quoteId: "11111111-2222-3333-4444-555555555555",
    requestId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    status: "InternalReview",
    goal: "Launch video",
    serviceCategory: null,
    ...overrides,
  }
}

describe("handleQuoteCommand — client view", () => {
  it("lists the invoking workspace's quotes, scoped server-side from the team id", async () => {
    const listActiveQuotesForWorkspace = vi.fn().mockResolvedValue([makeItem()])
    const listAllActiveQuotes = vi.fn()
    const resolveWorkspaceId = vi.fn().mockResolvedValue(WorkspaceId("ws-1"))
    const deps = makeDeps({ listActiveQuotesForWorkspace, listAllActiveQuotes, resolveWorkspaceId })

    const reply = await handleQuoteCommand(makeCommand(), deps)

    expect(resolveWorkspaceId).toHaveBeenCalledWith("T-CLIENT")
    expect(listActiveQuotesForWorkspace).toHaveBeenCalledWith(WorkspaceId("ws-1"))
    // Never reach across to the cross-client listing for a client.
    expect(listAllActiveQuotes).not.toHaveBeenCalled()
    expect(reply.response_type).toBe("ephemeral")
    expect(reply.text).toBe("You have 1 active quote.")
    // The link button opens the quote page and carries the quote id.
    const actionValues = JSON.stringify(reply.blocks)
    expect(actionValues).toContain(VIEW_QUOTE_ACTION)
    expect(actionValues).toContain("/q/11111111-2222-3333-4444-555555555555")
    expect(actionValues).toContain("11111111-2222-3333-4444-555555555555")
  })

  it("returns the empty-state without querying when the workspace has no Client", async () => {
    const listActiveQuotesForWorkspace = vi.fn()
    const deps = makeDeps({
      resolveWorkspaceId: vi.fn().mockResolvedValue(null),
      listActiveQuotesForWorkspace,
    })

    const reply = await handleQuoteCommand(makeCommand(), deps)

    expect(reply.text).toContain("don't have any active quotes")
    expect(listActiveQuotesForWorkspace).not.toHaveBeenCalled()
  })

  it("falls back to the client view when an admin runs it outside the review channel", async () => {
    const listAllActiveQuotes = vi.fn()
    const isAdmin = vi.fn().mockResolvedValue(true)
    const deps = makeDeps({
      isConfiguredChannel: vi.fn().mockReturnValue(false),
      isAdmin,
      listAllActiveQuotes,
    })

    await handleQuoteCommand(makeCommand(), deps)

    // Channel gate fails first, so admin status is never even consulted.
    expect(isAdmin).not.toHaveBeenCalled()
    expect(listAllActiveQuotes).not.toHaveBeenCalled()
  })
})

describe("handleQuoteCommand — admin view", () => {
  it("lists all clients' quotes for an admin in the review channel", async () => {
    const listAllActiveQuotes = vi.fn().mockResolvedValue([makeItem({ clientName: "Acme Co" })])
    const listActiveQuotesForWorkspace = vi.fn()
    const deps = makeDeps({
      isConfiguredChannel: vi.fn().mockReturnValue(true),
      isAdmin: vi.fn().mockResolvedValue(true),
      listAllActiveQuotes,
      listActiveQuotesForWorkspace,
    })

    const reply = await handleQuoteCommand(
      makeCommand({ teamId: "T-PROP", channelId: "C-REVIEW", userId: "U-ADMIN" }),
      deps,
    )

    expect(listAllActiveQuotes).toHaveBeenCalled()
    expect(listActiveQuotesForWorkspace).not.toHaveBeenCalled()
    expect(reply.text).toBe("1 active quote you can fetch.")
    expect(JSON.stringify(reply.blocks)).toContain("Acme Co")
  })

  it("falls back to the client view when a non-admin is in the review channel", async () => {
    const listAllActiveQuotes = vi.fn()
    const resolveWorkspaceId = vi.fn().mockResolvedValue(WorkspaceId("ws-prop"))
    const listActiveQuotesForWorkspace = vi.fn().mockResolvedValue([])
    const deps = makeDeps({
      isConfiguredChannel: vi.fn().mockReturnValue(true),
      isAdmin: vi.fn().mockResolvedValue(false),
      listAllActiveQuotes,
      resolveWorkspaceId,
      listActiveQuotesForWorkspace,
    })

    await handleQuoteCommand(makeCommand({ channelId: "C-REVIEW" }), deps)

    expect(listAllActiveQuotes).not.toHaveBeenCalled()
    expect(listActiveQuotesForWorkspace).toHaveBeenCalled()
  })
})
