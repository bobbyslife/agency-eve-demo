/**
 * Slack OAuth install flow for the self-owned Agency app.
 *
 * This module is the deep "OAuth install" seam from ADR-0007: it hides Slack's
 * `oauth.v2.access` exchange behind two narrow functions. `buildInstallUrl`
 * produces the authorize redirect a workspace administrator follows;
 * `completeInstall` exchanges the returned `code` for a Client Workspace's
 * long-lived bot token. The Slack network call is injected (`OAuthExchange`) so
 * the flow can be unit-tested without hitting Slack.
 */

import { WebClient } from "@slack/web-api"
import { env } from "../env"

/**
 * Bot scopes requested at install time, mirroring the app manifest (ADR-0007).
 *
 * Single-stream ingest subscribes to `message.*` history plus `chat:write` /
 * `im:write` for replies and `reactions:write` for the fast emoji ack on
 * processed messages. `users:read` and `team:read` let Agency resolve the human
 * name of the person who opened a Request and the company/workspace name for the
 * admin review (otherwise both show as raw Slack ids). There is intentionally no
 * `app_mentions:read` — mentions are detected by matching the bot user id in
 * message text. `assistant:write` lets Agency seed suggested prompts in Slack's
 * Agent messaging experience. There is intentionally no `chat:write.public`,
 * since the bot only posts in conversations it has joined.
 */
export const SLACK_BOT_SCOPES = [
  "channels:history",
  "im:history",
  "groups:history",
  "mpim:history",
  "chat:write",
  "assistant:write",
  "im:write",
  "reactions:write",
  "users:read",
  "team:read",
] as const

/** Slack's OAuth v2 authorize endpoint. */
const SLACK_AUTHORIZE_URL = "https://slack.com/oauth/v2/authorize"

/**
 * Outcome of a successful install: the per-workspace identity Agency persists.
 */
export interface CompletedInstall {
  /** Slack workspace/team id (`T…`). */
  readonly teamId: string
  /** Long-lived bot token (`xoxb-…`). */
  readonly botToken: string
  /** Slack user id of the installed bot, for mention detection. */
  readonly botUserId: string
  /** Granted OAuth scopes. */
  readonly scopes: readonly string[]
  /** Workspace display name, when Slack returned it. Seeds the Onboarding Scan. */
  readonly teamName?: string
  /** Slack user id that authorized the install, for Onboarding Scan attribution. */
  readonly installedByUserId?: string
}

/**
 * Raw `oauth.v2.access` response shape, narrowed to the fields the install flow
 * reads. Mirrors the Slack Web API so the default exchange can pass it straight
 * through.
 */
export interface OAuthExchangeResponse {
  readonly ok: boolean
  readonly access_token?: string
  readonly bot_user_id?: string
  readonly scope?: string
  readonly team?: { readonly id?: string; readonly name?: string }
  readonly authed_user?: { readonly id?: string }
  readonly error?: string
}

/**
 * Injectable Slack token exchange. The default implementation calls
 * `oauth.v2.access`; tests pass a stub.
 */
export type OAuthExchange = (input: { readonly code: string }) => Promise<OAuthExchangeResponse>

/** Raised when the OAuth code exchange fails or returns an incomplete payload. */
export class SlackOAuthError extends Error {
  readonly name = "SlackOAuthError"

  constructor(
    readonly reason: string,
    readonly slackError?: string,
  ) {
    super(
      slackError
        ? `Slack OAuth failed (${reason}): ${slackError}`
        : `Slack OAuth failed: ${reason}`,
    )
  }
}

function requireEnv(value: string | undefined, name: string): string {
  if (!value) {
    throw new SlackOAuthError(`${name} is not configured`)
  }
  return value
}

/**
 * Build the Slack authorize URL a workspace administrator is redirected to from
 * `GET /slack/install`.
 *
 * Includes the configured bot scopes, the app's client id and redirect URI, and
 * the caller-supplied `state` value (an opaque CSRF/correlation token echoed
 * back on the callback).
 */
export function buildInstallUrl(state: string): string {
  const url = new URL(SLACK_AUTHORIZE_URL)
  url.searchParams.set("client_id", requireEnv(env.SLACK_CLIENT_ID, "SLACK_CLIENT_ID"))
  url.searchParams.set("scope", SLACK_BOT_SCOPES.join(","))
  url.searchParams.set("redirect_uri", requireEnv(env.SLACK_REDIRECT_URI, "SLACK_REDIRECT_URI"))
  url.searchParams.set("state", state)
  return url.toString()
}

/**
 * Default `oauth.v2.access` exchange backed by the Slack Web API, using the
 * app's `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` / `SLACK_REDIRECT_URI`.
 */
function defaultExchange(): OAuthExchange {
  return async ({ code }) => {
    const client = new WebClient()
    return (await client.oauth.v2.access({
      client_id: requireEnv(env.SLACK_CLIENT_ID, "SLACK_CLIENT_ID"),
      client_secret: requireEnv(env.SLACK_CLIENT_SECRET, "SLACK_CLIENT_SECRET"),
      code,
      redirect_uri: requireEnv(env.SLACK_REDIRECT_URI, "SLACK_REDIRECT_URI"),
    })) as OAuthExchangeResponse
  }
}

/**
 * Exchange an OAuth `code` for a Client Workspace's bot token via
 * `oauth.v2.access` and return the install record.
 *
 * A failed exchange (Slack `ok: false`, or a response missing the team id /
 * bot token / bot user id) throws {@link SlackOAuthError} so the caller never
 * persists a partial install.
 */
export async function completeInstall(
  code: string,
  exchange: OAuthExchange = defaultExchange(),
): Promise<CompletedInstall> {
  const response = await exchange({ code })

  if (!response.ok) {
    throw new SlackOAuthError("oauth.v2.access returned not ok", response.error)
  }

  const teamId = response.team?.id
  const botToken = response.access_token
  const botUserId = response.bot_user_id
  if (!teamId || !botToken || !botUserId) {
    throw new SlackOAuthError("oauth.v2.access response missing team id, token, or bot user id")
  }

  const scopes = typeof response.scope === "string" ? response.scope.split(",").filter(Boolean) : []

  return {
    teamId,
    botToken,
    botUserId,
    scopes,
    ...(response.team?.name ? { teamName: response.team.name } : {}),
    ...(response.authed_user?.id ? { installedByUserId: response.authed_user.id } : {}),
  }
}
