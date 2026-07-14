import { describe, expect, it } from "vitest"
import { interpretSlackEvent, parseSlackEvent } from "../../../src/slack/router"

function appMentionPayload(overrides: Record<string, unknown> = {}) {
  return {
    type: "event_callback" as const,
    team_id: "T-123",
    event: {
      type: "app_mention" as const,
      team: "T-123",
      channel: "C-123",
      ts: "1234567890.0001",
      user: "U-123",
      text: "hello Agency",
      event_ts: "1234567890.0001",
      ...overrides,
    },
  }
}

describe("Slack Event Router", () => {
  it("returns a domain event for a valid event_callback payload", () => {
    const event = parseSlackEvent(appMentionPayload())

    expect(event).not.toBeNull()
    expect(event?.kind).toBe("slack.mention")
    expect(event?.channelId).toBe("C-123")
    expect(event?.userId).toBe("U-123")
    expect(event?.text).toBe("hello Agency")
    expect(event?.workspaceId).toBe("T-123")
    expect(event?.threadId).toBe("1234567890.0001")
    expect(event?.messageId).toBe("1234567890.0001")
  })

  it("returns null for a payload without an event", () => {
    const event = parseSlackEvent({ type: "url_verification", challenge: "x" })
    expect(event).toBeNull()
  })

  it("returns null when required fields are missing", () => {
    const event = parseSlackEvent({
      type: "event_callback",
      event: {
        type: "app_mention",
        // missing channel, ts, user
      },
    })
    expect(event).toBeNull()
  })

  it("uses thread_ts as threadId when the mention is inside a thread", () => {
    const event = parseSlackEvent(
      appMentionPayload({
        thread_ts: "1234567890.0000",
      }),
    )

    expect(event).not.toBeNull()
    expect(event?.threadId).toBe("1234567890.0000")
    expect(event?.messageId).toBe("1234567890.0001")
  })

  it("ignores message subtype events", () => {
    const event = parseSlackEvent(
      appMentionPayload({
        subtype: "bot_message",
      }),
    )

    expect(event).toBeNull()
  })

  it("parses a direct message event", () => {
    const event = parseSlackEvent({
      type: "event_callback" as const,
      team_id: "T-123",
      event: {
        type: "message" as const,
        team: "T-123",
        channel: "D-123",
        channel_type: "im",
        ts: "1234567890.0003",
        user: "U-123",
        text: "We make workflow automation software",
      },
    })

    expect(event).not.toBeNull()
    expect(event?.kind).toBe("slack.direct_message")
    expect(event?.channelId).toBe("D-123")
    expect(event?.channelType).toBe("im")
    expect(event?.threadId).toBe("D-123")
    expect(event?.messageId).toBe("1234567890.0003")
  })

  it("ignores direct message subtype events", () => {
    const event = parseSlackEvent({
      type: "event_callback" as const,
      team_id: "T-123",
      event: {
        type: "message" as const,
        team: "T-123",
        channel: "D-123",
        channel_type: "im",
        subtype: "bot_message",
        ts: "1234567890.0003",
        user: "U-123",
        text: "bot text",
      },
    })

    expect(event).toBeNull()
  })

  describe("single-stream parsing (botUserId)", () => {
    function dmMessagePayload(overrides: Record<string, unknown> = {}) {
      return {
        type: "event_callback" as const,
        team_id: "T-123",
        event: {
          type: "message" as const,
          team: "T-123",
          channel: "D-123",
          channel_type: "im",
          ts: "1234567890.0005",
          user: "U-123",
          text: "We make workflow automation software",
          ...overrides,
        },
      }
    }

    it("parses a DM message event as slack.direct_message with botUserId provided", () => {
      const event = parseSlackEvent(dmMessagePayload(), { botUserId: "U-BOT" })

      expect(event?.kind).toBe("slack.direct_message")
      expect(event?.channelType).toBe("im")
      expect(event?.channelId).toBe("D-123")
      // DM thread key is the channel id, so multi-turn DMs resolve one Request.
      expect(event?.threadId).toBe("D-123")
      expect(event?.messageId).toBe("1234567890.0005")
    })

    it("accepts a threaded assistant follow-up (no subtype) on the same thread root", () => {
      const event = parseSlackEvent(
        dmMessagePayload({ thread_ts: "1234567890.0001", text: "more detail" }),
        { botUserId: "U-BOT" },
      )

      expect(event?.kind).toBe("slack.direct_message")
      expect(event?.threadId).toBe("1234567890.0001")
    })

    it("keeps a DM a direct_message even when its text mentions the bot", () => {
      const event = parseSlackEvent(dmMessagePayload({ text: "hey <@U-BOT> hello" }), {
        botUserId: "U-BOT",
      })
      expect(event?.kind).toBe("slack.direct_message")
    })

    it("rejects a bot-authored DM (bot_id set) so the agent never replies to itself", () => {
      const event = parseSlackEvent(dmMessagePayload({ bot_id: "B-999", user: undefined }), {
        botUserId: "U-BOT",
      })
      expect(event).toBeNull()
    })

    it("rejects a DM subtype event in single-stream mode", () => {
      const event = parseSlackEvent(dmMessagePayload({ subtype: "message_changed" }), {
        botUserId: "U-BOT",
      })
      expect(event).toBeNull()
    })

    it("rejects assistant_app_thread as a normal subtype in single-stream mode", () => {
      const result = interpretSlackEvent(
        dmMessagePayload({
          subtype: "assistant_app_thread",
          thread_ts: "1234567890.0001",
          text: "hi",
        }),
        { botUserId: "U-BOT" },
      )

      expect(result).toEqual({ outcome: "ignored", reason: "unsupported_subtype" })
    })

    it("rejects a DM missing required fields", () => {
      const event = parseSlackEvent(dmMessagePayload({ channel: undefined }), {
        botUserId: "U-BOT",
      })
      expect(event).toBeNull()
    })

    it("derives the workspace from the wrapper team_id when the event omits team", () => {
      const event = parseSlackEvent(dmMessagePayload({ team: undefined }), { botUserId: "U-BOT" })
      expect(event?.workspaceId).toBe("T-123")
    })

    it("treats a channel message that mentions the bot as a mention", () => {
      const event = parseSlackEvent(
        {
          type: "event_callback" as const,
          team_id: "T-123",
          event: {
            type: "message" as const,
            team: "T-123",
            channel: "C-123",
            channel_type: "channel",
            ts: "1234567890.0006",
            user: "U-123",
            text: "hey <@U-BOT> can you help",
          },
        },
        { botUserId: "U-BOT" },
      )
      expect(event?.kind).toBe("slack.mention")
    })

    it("treats a channel message without the bot mention as a thread reply", () => {
      const event = parseSlackEvent(
        {
          type: "event_callback" as const,
          team_id: "T-123",
          event: {
            type: "message" as const,
            team: "T-123",
            channel: "C-123",
            channel_type: "channel",
            ts: "1234567890.0007",
            user: "U-123",
            text: "just chatting, no mention",
          },
        },
        { botUserId: "U-BOT" },
      )
      expect(event?.kind).toBe("slack.thread.reply")
    })

    function channelMessagePayload(overrides: Record<string, unknown> = {}) {
      return {
        type: "event_callback" as const,
        team_id: "T-123",
        event: {
          type: "message" as const,
          team: "T-123",
          channel: "C-123",
          channel_type: "channel",
          ts: "1234567890.0008",
          user: "U-123",
          text: "hey <@U-BOT> can you help",
          ...overrides,
        },
      }
    }

    it("classifies an untagged reply inside an existing thread as slack.thread.reply", () => {
      const event = parseSlackEvent(
        channelMessagePayload({
          // No `<@U-BOT>` in the text, and the message lives under a thread root.
          text: "We can confirm the scope.",
          thread_ts: "1234567890.0001",
          user: "U-TEAMMATE",
        }),
        { botUserId: "U-BOT" },
      )

      expect(event?.kind).toBe("slack.thread.reply")
      // Anchored on the thread root so it resolves the Request the mention opened,
      // even though the reply comes from a different participant.
      expect(event?.threadId).toBe("1234567890.0001")
      expect(event?.userId).toBe("U-TEAMMATE")
    })

    it("does not treat a message mentioning a different user as a bot mention", () => {
      const event = parseSlackEvent(channelMessagePayload({ text: "ping <@U-OTHER> please" }), {
        botUserId: "U-BOT",
      })
      expect(event?.kind).toBe("slack.thread.reply")
    })

    it("anchors a top-level channel mention's Request on its own ts", () => {
      const event = parseSlackEvent(channelMessagePayload(), { botUserId: "U-BOT" })

      expect(event?.kind).toBe("slack.mention")
      // No thread_ts on a fresh top-level message, so the thread root is the ts.
      expect(event?.threadId).toBe("1234567890.0008")
      expect(event?.messageId).toBe("1234567890.0008")
    })

    it("anchors a mention inside an existing thread on the thread root", () => {
      const event = parseSlackEvent(channelMessagePayload({ thread_ts: "1234567890.0001" }), {
        botUserId: "U-BOT",
      })

      expect(event?.kind).toBe("slack.mention")
      // Mention deep in a thread keys the Request on the thread root, not the ts,
      // so later untagged replies in the same thread resolve to one Request.
      expect(event?.threadId).toBe("1234567890.0001")
      expect(event?.messageId).toBe("1234567890.0008")
    })

    // Slice 05: private channels (`groups`) and group DMs (`mpim`) flow through
    // the same single-stream `message.*` parser. They are not `im`, so the
    // mention + thread-continuity rules carry over from public channels
    // unchanged — a `<@botUserId>` message starts a Request, an untagged reply
    // continues it, and the surface narrows to `channel` (never `im`).
    describe("private channels (groups) and group DMs (mpim)", () => {
      function privateChannelPayload(overrides: Record<string, unknown> = {}) {
        return {
          type: "event_callback" as const,
          team_id: "T-123",
          event: {
            type: "message" as const,
            team: "T-123",
            channel: "G-123",
            channel_type: "group",
            ts: "1234567890.0010",
            user: "U-123",
            text: "hey <@U-BOT> can you help",
            ...overrides,
          },
        }
      }

      function groupDmPayload(overrides: Record<string, unknown> = {}) {
        return {
          type: "event_callback" as const,
          team_id: "T-123",
          event: {
            type: "message" as const,
            team: "T-123",
            channel: "G-MPIM-1",
            channel_type: "mpim",
            ts: "1234567890.0011",
            user: "U-123",
            text: "hey <@U-BOT> can you help",
            ...overrides,
          },
        }
      }

      it("treats a private-channel message mentioning the bot as a mention", () => {
        const event = parseSlackEvent(privateChannelPayload(), { botUserId: "U-BOT" })

        expect(event?.kind).toBe("slack.mention")
        // A private channel is not a DM, so the surface stays `channel`.
        expect(event?.channelType).toBe("channel")
        expect(event?.channelId).toBe("G-123")
        // No thread_ts on a fresh top-level message, so the thread root is the ts.
        expect(event?.threadId).toBe("1234567890.0010")
      })

      it("continues a private-channel Request from an untagged thread reply", () => {
        const event = parseSlackEvent(
          privateChannelPayload({
            text: "We can confirm the scope.",
            thread_ts: "1234567890.0010",
            user: "U-TEAMMATE",
          }),
          { botUserId: "U-BOT" },
        )

        expect(event?.kind).toBe("slack.thread.reply")
        // Anchored on the thread root so it resolves the Request the mention opened.
        expect(event?.threadId).toBe("1234567890.0010")
        expect(event?.userId).toBe("U-TEAMMATE")
      })

      it("filters a bot-authored private-channel message so the agent never replies to itself", () => {
        const event = parseSlackEvent(privateChannelPayload({ bot_id: "B-999", user: undefined }), {
          botUserId: "U-BOT",
        })
        expect(event).toBeNull()
      })

      it("filters a private-channel subtype event (edits/joins)", () => {
        const event = parseSlackEvent(privateChannelPayload({ subtype: "channel_join" }), {
          botUserId: "U-BOT",
        })
        expect(event).toBeNull()
      })

      it("treats a group-DM message mentioning the bot as a mention", () => {
        const event = parseSlackEvent(groupDmPayload(), { botUserId: "U-BOT" })

        expect(event?.kind).toBe("slack.mention")
        // An mpim is a group DM, not a 1:1 `im`, so the surface stays `channel`.
        expect(event?.channelType).toBe("channel")
        expect(event?.channelId).toBe("G-MPIM-1")
        expect(event?.threadId).toBe("1234567890.0011")
      })

      it("continues a group-DM Request from an untagged thread reply", () => {
        const event = parseSlackEvent(
          groupDmPayload({
            text: "Sounds good, proceed.",
            thread_ts: "1234567890.0011",
            user: "U-TEAMMATE",
          }),
          { botUserId: "U-BOT" },
        )

        expect(event?.kind).toBe("slack.thread.reply")
        expect(event?.threadId).toBe("1234567890.0011")
        expect(event?.userId).toBe("U-TEAMMATE")
      })

      it("treats an untagged group-DM top-level message as a thread reply", () => {
        const event = parseSlackEvent(groupDmPayload({ text: "just chatting, no mention" }), {
          botUserId: "U-BOT",
        })
        expect(event?.kind).toBe("slack.thread.reply")
      })

      it("filters a bot-authored group-DM message", () => {
        const event = parseSlackEvent(groupDmPayload({ bot_id: "B-999", user: undefined }), {
          botUserId: "U-BOT",
        })
        expect(event).toBeNull()
      })

      it("filters a group-DM subtype event", () => {
        const event = parseSlackEvent(groupDmPayload({ subtype: "message_changed" }), {
          botUserId: "U-BOT",
        })
        expect(event).toBeNull()
      })
    })
  })

  describe("interpretSlackEvent classification", () => {
    function channelPayload(overrides: Record<string, unknown> = {}) {
      return {
        type: "event_callback" as const,
        team_id: "T-123",
        event: {
          type: "message" as const,
          team: "T-123",
          channel: "C-123",
          channel_type: "channel",
          ts: "1234567890.0001",
          user: "U-123",
          text: "hey <@U-BOT> help",
          ...overrides,
        },
      }
    }

    it("returns the parsed event for a supported message", () => {
      const result = interpretSlackEvent(channelPayload(), { botUserId: "U-BOT" })
      expect(result.outcome).toBe("event")
      if (result.outcome === "event") {
        expect(result.event.kind).toBe("slack.mention")
      }
    })

    it("classifies a bot-authored echo as a routine skip, not unparseable", () => {
      const result = interpretSlackEvent(
        channelPayload({ bot_id: "B0BE77AA79P", user: undefined }),
        { botUserId: "U-BOT" },
      )
      expect(result).toEqual({ outcome: "ignored", reason: "bot_authored" })
    })

    it("classifies an edit/join subtype as a routine skip", () => {
      const result = interpretSlackEvent(channelPayload({ subtype: "channel_join" }), {
        botUserId: "U-BOT",
      })
      expect(result).toEqual({ outcome: "ignored", reason: "unsupported_subtype" })
    })

    it("classifies assistant_app_thread as a routine unsupported subtype", () => {
      const result = interpretSlackEvent(
        channelPayload({ subtype: "assistant_app_thread", text: "   " }),
        { botUserId: "U-BOT" },
      )
      expect(result).toEqual({ outcome: "ignored", reason: "unsupported_subtype" })
    })

    it("flags a non-event_callback payload as unparseable", () => {
      const result = interpretSlackEvent({ type: "url_verification", challenge: "x" })
      expect(result).toEqual({ outcome: "unparseable", reason: "not_event_callback" })
    })

    it("flags a payload missing the channel as unparseable", () => {
      const result = interpretSlackEvent(channelPayload({ channel: undefined }), {
        botUserId: "U-BOT",
      })
      expect(result).toEqual({ outcome: "unparseable", reason: "missing_channel" })
    })
  })
})
