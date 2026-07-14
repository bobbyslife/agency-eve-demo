import { runOnboardingScan } from "../../src/memory/onboarding.js"

/**
 * Resolve the trusted client id for the current session.
 *
 * `clientId` is an identity value, never something the model should type — it
 * mis-copies long random ids (a single corrupted nibble produces a UUID that
 * passes a format check but fails the foreign key). Tools and instructions
 * resolve it here instead and bind it server-side.
 *
 * In a real Slack thread the client is resolved from the workspace at the
 * channel boundary; in a raw `npx eve dev` session there is no Slack identity,
 * so we resolve-or-create a stable dev client. The onboarding scan is
 * idempotent, so the dev client is created once and reused on every session.
 *
 * Returns `null` when no client can be resolved (e.g. the database is
 * unreachable) so callers can fail safe rather than fabricate an id.
 */

// Stable identity for the local dev workspace. The onboarding scan keys off the
// slackWorkspaceId, so this resolves to the same client on every dev session.
const DEV_WORKSPACE_ID = "dev-local"
const DEV_TEAM_NAME = "Local Dev Workspace"
const DEV_INSTALLED_BY = "dev"

export async function resolveSessionClientId(): Promise<string | null> {
  try {
    const { clientId } = await runOnboardingScan({
      slackWorkspaceId: DEV_WORKSPACE_ID,
      slackTeamName: DEV_TEAM_NAME,
      installedByUserId: DEV_INSTALLED_BY,
    })
    return clientId
  } catch {
    return null
  }
}
