import { describe, expect, it, vi } from "vitest"
import {
  handlePipelineCommand,
  type PipelineCommandDependencies,
} from "../../../src/handlers/pipeline-command"
import type { PipelineItem } from "../../../src/slack/pipeline-formatter"
import type { SlackSlashCommand } from "../../../src/slack/slash-command"

function makeCommand(overrides: Partial<SlackSlashCommand> = {}): SlackSlashCommand {
  return {
    command: "/pipeline",
    text: "",
    teamId: "T-PROP",
    userId: "U-ADMIN",
    channelId: "C-REVIEW",
    responseUrl: "https://hooks.slack.com/commands/response",
    triggerId: "trigger-1",
    ...overrides,
  }
}

function makeDeps(
  overrides: Partial<PipelineCommandDependencies> = {},
): PipelineCommandDependencies {
  return {
    isConfiguredChannel: vi.fn().mockReturnValue(true),
    isAdmin: vi.fn().mockResolvedValue(true),
    listPipelineRequests: vi.fn().mockResolvedValue([]),
    ...overrides,
  }
}

function makeItem(overrides: Partial<PipelineItem> = {}): PipelineItem {
  return {
    id: "11111111-2222-3333-4444-555555555555",
    status: "InternalReview",
    channelId: "C999",
    updatedAt: new Date("2026-06-01T12:00:00Z"),
    clientName: "Acme Co",
    goal: "Launch video",
    serviceCategory: null,
    ...overrides,
  }
}

describe("handlePipelineCommand", () => {
  it("rejects invocations outside the configured review channel without touching data", async () => {
    const listPipelineRequests = vi.fn()
    const isAdmin = vi.fn()
    const deps = makeDeps({
      isConfiguredChannel: vi.fn().mockReturnValue(false),
      isAdmin,
      listPipelineRequests,
    })

    const reply = await handlePipelineCommand(makeCommand({ channelId: "C-RANDOM" }), deps)

    expect(reply.text).toContain("review channel")
    // Fail closed before any authorization or data access.
    expect(isAdmin).not.toHaveBeenCalled()
    expect(listPipelineRequests).not.toHaveBeenCalled()
  })

  it("rejects non-admins even in the review channel", async () => {
    const listPipelineRequests = vi.fn()
    const deps = makeDeps({
      isAdmin: vi.fn().mockResolvedValue(false),
      listPipelineRequests,
    })

    const reply = await handlePipelineCommand(makeCommand(), deps)

    expect(reply.text).toContain("restricted to Propaganda admins")
    expect(listPipelineRequests).not.toHaveBeenCalled()
  })

  it("checks admin against the invoking Slack user id", async () => {
    const isAdmin = vi.fn().mockResolvedValue(true)
    const deps = makeDeps({ isAdmin })

    await handlePipelineCommand(makeCommand({ userId: "U-SOMEONE" }), deps)

    expect(isAdmin).toHaveBeenCalledWith("U-SOMEONE")
  })

  it("lists the cross-client pipeline for an authorized admin", async () => {
    const deps = makeDeps({
      listPipelineRequests: vi.fn().mockResolvedValue([makeItem()]),
    })

    const reply = await handlePipelineCommand(makeCommand(), deps)

    expect(reply.response_type).toBe("ephemeral")
    expect(reply.text).toBe("1 active request in the pipeline.")
    expect(reply.blocks.some((b) => b.type === "header")).toBe(true)
  })
})
