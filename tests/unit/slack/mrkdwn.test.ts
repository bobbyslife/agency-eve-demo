import { describe, expect, it } from "vitest"
import { markdownToMrkdwn } from "../../../src/slack/mrkdwn"

describe("markdownToMrkdwn", () => {
  it("converts Markdown bold to Slack mrkdwn bold", () => {
    expect(markdownToMrkdwn("**what:** a landing page")).toBe("*what:* a landing page")
  })

  it("converts double-underscore bold to Slack mrkdwn bold", () => {
    expect(markdownToMrkdwn("__what__")).toBe("*what*")
  })

  it("converts Markdown strikethrough to Slack mrkdwn strikethrough", () => {
    expect(markdownToMrkdwn("~~removed~~")).toBe("~removed~")
  })

  it("converts Markdown links to Slack mrkdwn links", () => {
    expect(markdownToMrkdwn("[example](https://example.com)")).toBe("<https://example.com|example>")
  })

  it("leaves code spans unchanged", () => {
    expect(markdownToMrkdwn("use `**bold**` here")).toBe("use `**bold**` here")
  })

  it("leaves fenced code blocks unchanged", () => {
    const input = "```\n**bold**\n```"
    expect(markdownToMrkdwn(input)).toBe(input)
  })

  it("converts bold outside code but leaves bold inside code", () => {
    expect(markdownToMrkdwn("**outer** and `**inner**`")).toBe("*outer* and `**inner**`")
  })

  it("returns plain text unchanged", () => {
    expect(markdownToMrkdwn("plain text")).toBe("plain text")
  })
})
