import { describe, expect, it } from "vitest"
import {
  buildInstallUrl,
  completeInstall,
  type OAuthExchange,
  SLACK_BOT_SCOPES,
  SlackOAuthError,
} from "../../../src/slack/oauth"

describe("buildInstallUrl", () => {
  it("targets Slack's authorize endpoint with client id, scopes, redirect, and state", () => {
    const url = new URL(buildInstallUrl("state-123"))

    expect(url.origin + url.pathname).toBe("https://slack.com/oauth/v2/authorize")
    expect(url.searchParams.get("client_id")).toBe("test-client-id")
    expect(url.searchParams.get("redirect_uri")).toBe("https://localhost/slack/oauth/callback")
    expect(url.searchParams.get("state")).toBe("state-123")
  })

  it("includes every configured bot scope", () => {
    const url = new URL(buildInstallUrl("state-123"))
    const scopes = url.searchParams.get("scope")?.split(",") ?? []

    for (const scope of SLACK_BOT_SCOPES) {
      expect(scopes).toContain(scope)
    }
  })

  it("does not request app_mentions:read (single-stream ingest)", () => {
    const url = new URL(buildInstallUrl("state-123"))
    const scopes = url.searchParams.get("scope")?.split(",") ?? []

    expect(scopes).not.toContain("app_mentions:read")
  })

  it("requests assistant:write so the Agent messaging tab can show suggested prompts", () => {
    expect(SLACK_BOT_SCOPES).toContain("assistant:write")
  })

  it("requests users:read and team:read so reviews can resolve people and company names", () => {
    expect(SLACK_BOT_SCOPES).toContain("users:read")
    expect(SLACK_BOT_SCOPES).toContain("team:read")
  })
})

describe("completeInstall", () => {
  it("maps a successful oauth.v2.access response to an install record", async () => {
    const exchange: OAuthExchange = async ({ code }) => {
      expect(code).toBe("auth-code")
      return {
        ok: true,
        access_token: "xoxb-workspace-token",
        bot_user_id: "U-BOT",
        scope: "channels:history,chat:write,im:write",
        team: { id: "T-WORKSPACE", name: "Acme" },
      }
    }

    const install = await completeInstall("auth-code", exchange)

    expect(install).toEqual({
      teamId: "T-WORKSPACE",
      botToken: "xoxb-workspace-token",
      botUserId: "U-BOT",
      scopes: ["channels:history", "chat:write", "im:write"],
      teamName: "Acme",
    })
  })

  it("captures the team name and authorizing user for the Onboarding Scan", async () => {
    const exchange: OAuthExchange = async () => ({
      ok: true,
      access_token: "xoxb-workspace-token",
      bot_user_id: "U-BOT",
      scope: "chat:write",
      team: { id: "T-WORKSPACE", name: "Acme" },
      authed_user: { id: "U-INSTALLER" },
    })

    const install = await completeInstall("auth-code", exchange)

    expect(install.teamName).toBe("Acme")
    expect(install.installedByUserId).toBe("U-INSTALLER")
  })

  it("omits teamName and installedByUserId when Slack does not return them", async () => {
    const exchange: OAuthExchange = async () => ({
      ok: true,
      access_token: "xoxb-workspace-token",
      bot_user_id: "U-BOT",
      scope: "chat:write",
      team: { id: "T-WORKSPACE" },
    })

    const install = await completeInstall("auth-code", exchange)

    expect(install.teamName).toBeUndefined()
    expect(install.installedByUserId).toBeUndefined()
  })

  it("throws a typed error when Slack responds not ok", async () => {
    const exchange: OAuthExchange = async () => ({ ok: false, error: "invalid_code" })

    await expect(completeInstall("bad-code", exchange)).rejects.toBeInstanceOf(SlackOAuthError)
  })

  it("surfaces the Slack error reason on failure", async () => {
    const exchange: OAuthExchange = async () => ({ ok: false, error: "invalid_code" })

    await expect(completeInstall("bad-code", exchange)).rejects.toThrow(/invalid_code/)
  })

  it("throws when the response is ok but missing the bot token", async () => {
    const exchange: OAuthExchange = async () => ({
      ok: true,
      bot_user_id: "U-BOT",
      team: { id: "T-WORKSPACE" },
    })

    await expect(completeInstall("auth-code", exchange)).rejects.toBeInstanceOf(SlackOAuthError)
  })

  it("throws when the response is ok but missing the team id", async () => {
    const exchange: OAuthExchange = async () => ({
      ok: true,
      access_token: "xoxb-workspace-token",
      bot_user_id: "U-BOT",
    })

    await expect(completeInstall("auth-code", exchange)).rejects.toBeInstanceOf(SlackOAuthError)
  })

  it("defaults to no scopes when the response omits the scope field", async () => {
    const exchange: OAuthExchange = async () => ({
      ok: true,
      access_token: "xoxb-workspace-token",
      bot_user_id: "U-BOT",
      team: { id: "T-WORKSPACE" },
    })

    const install = await completeInstall("auth-code", exchange)

    expect(install.scopes).toEqual([])
  })
})
