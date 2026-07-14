import type {
  InstallationStore,
  SaveInstallInput,
  SlackInstallation,
} from "../../src/slack/installation-store"

export interface FakeInstallationStoreResult {
  readonly store: InstallationStore
  readonly installs: Map<string, SlackInstallation>
}

/**
 * Create an in-memory {@link InstallationStore} for unit tests.
 *
 * `saveInstall` upserts into a `Map` keyed by `teamId`, matching the production
 * Drizzle store's `onConflictDoUpdate` on the `team_id` primary key. The
 * returned `installs` map is the source of truth used by the store.
 */
export function createFakeInstallationStore(): FakeInstallationStoreResult {
  const installs = new Map<string, SlackInstallation>()

  const store: InstallationStore = {
    async getInstall(teamId: string): Promise<SlackInstallation | null> {
      return installs.get(teamId) ?? null
    },

    async saveInstall(record: SaveInstallInput): Promise<void> {
      installs.set(record.teamId, {
        teamId: record.teamId,
        botToken: record.botToken,
        botUserId: record.botUserId,
        scopes: [...record.scopes],
        installedAt: new Date(),
      })
    },
  }

  return { store, installs }
}
