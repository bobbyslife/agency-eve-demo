import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockEnv, mockPostMessage, mockGetSlackTokenForWorkspace } = vi.hoisted(() => ({
  mockEnv: {
    PROPAGANDA_REVIEW_CHANNEL_ID: "C-REVIEW",
    PROPAGANDA_WORKSPACE_ID: undefined,
  } as Record<string, string | undefined>,
  mockPostMessage: vi.fn(),
  mockGetSlackTokenForWorkspace: vi.fn(),
}))

vi.mock("../../../src/env", () => ({
  env: mockEnv,
}))

vi.mock("../../../src/slack/messenger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/slack/messenger")>()
  return {
    ...actual,
    postMessage: mockPostMessage,
    getSlackTokenForWorkspace: mockGetSlackTokenForWorkspace,
  }
})

import { SlackMessengerError } from "../../../src/slack/messenger"
import { sendReviewMessage } from "../../../src/slack/propaganda-messenger"

describe("sendReviewMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEnv["PROPAGANDA_REVIEW_CHANNEL_ID"] = "C-REVIEW"
    mockEnv["PROPAGANDA_WORKSPACE_ID"] = undefined
    mockPostMessage.mockResolvedValue({ ok: true, messageId: "1234.5678" })
    mockGetSlackTokenForWorkspace.mockResolvedValue(null)
  })

  it("posts to the review channel with the Propaganda Workspace install token", async () => {
    mockEnv["PROPAGANDA_WORKSPACE_ID"] = "T-PROPAGANDA"
    mockGetSlackTokenForWorkspace.mockResolvedValue("xoxb-install")

    const result = await sendReviewMessage([])

    expect(mockGetSlackTokenForWorkspace).toHaveBeenCalledWith("T-PROPAGANDA")
    expect(mockPostMessage).toHaveBeenCalledWith({
      channelId: "C-REVIEW",
      blocks: [],
      token: "xoxb-install",
    })
    expect(result).toEqual({
      channelId: "C-REVIEW",
      threadId: "1234.5678",
      messageId: "1234.5678",
    })
  })

  it("never falls back to a token-less post when the install token is missing", async () => {
    mockEnv["PROPAGANDA_WORKSPACE_ID"] = "T-PROPAGANDA"
    mockGetSlackTokenForWorkspace.mockResolvedValue(null)

    await expect(sendReviewMessage([])).rejects.toBeInstanceOf(SlackMessengerError)
    expect(mockPostMessage).not.toHaveBeenCalled()
  })

  it("throws when PROPAGANDA_WORKSPACE_ID is not configured", async () => {
    await expect(sendReviewMessage([])).rejects.toBeInstanceOf(SlackMessengerError)
    expect(mockGetSlackTokenForWorkspace).not.toHaveBeenCalled()
    expect(mockPostMessage).not.toHaveBeenCalled()
  })
})
