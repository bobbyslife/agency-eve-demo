/**
 * Raw Slack event types.
 *
 * These shapes are intentionally loose at the boundary. The Slack Event Router
 * validates and narrows them into the platform-agnostic `SlackDomainEvent`
 * defined in `src/shared/types.ts` before any domain logic sees them.
 */

/** The team object nested inside many Slack event payloads. */
export interface SlackTeam {
  readonly id: string
  readonly domain?: string
}

/** A Slack channel reference. */
export interface SlackChannel {
  readonly id: string
  readonly name?: string
}

/** A Slack user reference. */
export interface SlackUser {
  readonly id: string
  readonly username?: string
  readonly name?: string
}

/** The message sub-object present in app-mention and message events. */
export interface SlackMessageEvent {
  readonly type: string
  readonly user?: string
  readonly channel?: string
  readonly channel_type?: string
  readonly ts?: string
  readonly thread_ts?: string
  readonly text?: string
  readonly team?: string | SlackTeam
  readonly event_ts?: string
  readonly subtype?: string
  /** Set when the message was authored by a bot; such events are dropped so the agent never replies to itself. */
  readonly bot_id?: string
}

/** App Home event sent when a user opens the app's Home or Messages tab. */
export interface AppHomeOpenedEvent {
  readonly type: "app_home_opened"
  readonly user?: string
  readonly channel?: string
  readonly tab?: "home" | "messages" | string
  readonly team?: string | SlackTeam
  readonly event_ts?: string
}

export type SlackEvent = SlackMessageEvent | AppHomeOpenedEvent

/**
 * Raw Slack Events API payload delivered to `POST /slack/events`.
 *
 * Slack sends either an URL verification challenge or an event wrapper.
 */
export interface SlackEventPayload {
  readonly token?: string
  readonly challenge?: string
  readonly type?: "url_verification" | "event_callback"
  readonly team_id?: string
  readonly api_app_id?: string
  readonly event?: SlackEvent & Record<string, unknown>
  readonly event_id?: string
  readonly event_time?: number
  readonly authed_users?: readonly string[]
  readonly authorizations?: readonly Record<string, unknown>[]
}

/** URL verification challenge sent when configuring the Slack Events API. */
export interface SlackUrlVerificationPayload {
  readonly type: "url_verification"
  readonly token: string
  readonly challenge: string
}

/** Event callback wrapper for all real-time Slack events. */
export interface SlackEventCallbackPayload {
  readonly type: "event_callback"
  readonly team_id: string
  readonly api_app_id: string
  readonly event: SlackEvent
  readonly event_id: string
  readonly event_time: number
}
