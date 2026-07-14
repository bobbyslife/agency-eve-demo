import { describe, expect, it, vi } from "vitest"
import {
  handleRequestsCommand,
  type RequestsCommandDependencies,
} from "../../../src/handlers/requests-command"
import { WorkspaceId } from "../../../src/shared/types"
import type { RequestStatusItem } from "../../../src/slack/request-status-formatter"
import { parseSlashCommand, type SlackSlashCommand } from "../../../src/slack/slash-command"

function makeCommand(overrides: Partial<SlackSlashCommand> = {}): SlackSlashCommand {
  return {
    command: "/requests",
    text: "",
    teamId: "T123",
    userId: "U123",
    channelId: "C123",
    responseUrl: "https://hooks.slack.com/commands/response",
    triggerId: "trigger-1",
    ...overrides,
  }
}

function makeDeps(
  overrides: Partial<RequestsCommandDependencies> = {},
): RequestsCommandDependencies {
  return {
    resolveWorkspaceId: vi.fn().mockResolvedValue(WorkspaceId("ws-1")),
    listActiveRequests: vi.fn().mockResolvedValue([]),
    ...overrides,
  }
}

function makeItem(overrides: Partial<RequestStatusItem> = {}): RequestStatusItem {
  return {
    id: "11111111-2222-3333-4444-555555555555",
    status: "DraftingQuote",
    channelId: "C999",
    updatedAt: new Date("2026-06-01T12:00:00Z"),
    goal: "Launch video",
    serviceCategory: null,
    ...overrides,
  }
}

describe("parseSlashCommand", () => {
  it("parses a flat urlencoded slash command body", () => {
    const body =
      "command=%2Frequests&text=&team_id=T123&user_id=U123&channel_id=C123&response_url=https%3A%2F%2Fhooks.slack.com%2Fx&trigger_id=tr1"
    const parsed = parseSlashCommand(body)

    expect(parsed).toEqual({
      command: "/requests",
      text: "",
      teamId: "T123",
      userId: "U123",
      channelId: "C123",
      responseUrl: "https://hooks.slack.com/x",
      triggerId: "tr1",
    })
  })

  it("returns null when identifying fields are missing", () => {
    expect(parseSlashCommand("text=hello")).toBeNull()
  })
})

describe("handleRequestsCommand", () => {
  it("resolves the workspace from team_id, never from the command text", async () => {
    const resolveWorkspaceId = vi.fn().mockResolvedValue(WorkspaceId("ws-1"))
    const deps = makeDeps({ resolveWorkspaceId })

    await handleRequestsCommand(makeCommand({ text: "T-EVIL-INJECTED" }), deps)

    expect(resolveWorkspaceId).toHaveBeenCalledWith("T123")
  })

  it("lists the workspace's active requests and renders an ephemeral reply", async () => {
    const deps = makeDeps({
      listActiveRequests: vi.fn().mockResolvedValue([makeItem()]),
    })

    const reply = await handleRequestsCommand(makeCommand(), deps)

    expect(reply.response_type).toBe("ephemeral")
    expect(reply.text).toBe("You have 1 active request.")
    expect(reply.blocks.some((b) => b.type === "header")).toBe(true)
  })

  it("returns an empty-state reply when the team has no Client on record", async () => {
    const listActiveRequests = vi.fn()
    const deps = makeDeps({
      resolveWorkspaceId: vi.fn().mockResolvedValue(null),
      listActiveRequests,
    })

    const reply = await handleRequestsCommand(makeCommand(), deps)

    expect(listActiveRequests).not.toHaveBeenCalled()
    expect(reply.text).toBe("You don't have any active requests right now.")
  })
})
