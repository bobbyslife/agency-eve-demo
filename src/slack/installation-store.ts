/**
 * Per-workspace Slack install token store.
 *
 * This module hides the `slack_installations` table behind a narrow `Store`
 * interface so callers resolve a Client Workspace's bot token without knowing
 * about Drizzle. Production code uses the Drizzle-backed store; unit tests
 * supply an in-memory store via the DI seam, mirroring `lifecycle/manager.ts`.
 *
 * Rotation is off (ADR-0007): `saveInstall` upserts the whole record, so
 * re-installing a workspace replaces its token rather than duplicating a row.
 */

import { eq } from "drizzle-orm"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"

/**
 * A stored Slack install for one Client Workspace, keyed by Slack `team_id`.
 */
export interface SlackInstallation {
  /** Slack workspace/team id (`T…`). */
  readonly teamId: string
  /** Long-lived bot token (`xoxb-…`) for outbound Web API calls. */
  readonly botToken: string
  /** Slack user id of the installed bot, used for mention detection. */
  readonly botUserId: string
  /** Granted OAuth scopes. */
  readonly scopes: readonly string[]
  /** When the install was written. */
  readonly installedAt: Date
}

/**
 * Input to {@link InstallationStore.saveInstall}. `installedAt` is assigned by
 * the store so callers never have to supply a clock.
 */
export interface SaveInstallInput {
  readonly teamId: string
  readonly botToken: string
  readonly botUserId: string
  readonly scopes: readonly string[]
}

/**
 * Narrow persistence seam for Slack installs. The OAuth callback writes through
 * `saveInstall`; the outbound messenger reads through `getInstall`.
 */
export interface InstallationStore {
  /** Return the install for a Slack team id, or `null` when none exists. */
  getInstall(teamId: string): Promise<SlackInstallation | null>
  /** Upsert the install for a Slack team id (replaces any existing row). */
  saveInstall(record: SaveInstallInput): Promise<void>
}

/** Coerce the JSONB `scopes` column into a readonly string array. */
function rowScopes(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string") : []
}

/**
 * Create a Drizzle-backed {@link InstallationStore} for production use.
 *
 * All reads and writes stay within the provided Drizzle client. `saveInstall`
 * relies on a single `onConflictDoUpdate` against the `team_id` primary key so
 * concurrent installs of the same workspace resolve to one row.
 */
export function createDrizzleInstallationStore(db: Db): InstallationStore {
  return {
    async getInstall(teamId: string): Promise<SlackInstallation | null> {
      const rows = await db
        .select()
        .from(schema.slackInstallations)
        .where(eq(schema.slackInstallations.teamId, teamId))
        .limit(1)

      const row = rows[0]
      if (!row) {
        return null
      }

      return {
        teamId: row.teamId,
        botToken: row.botToken,
        botUserId: row.botUserId,
        scopes: rowScopes(row.scopes),
        installedAt: row.installedAt,
      }
    },

    async saveInstall(record: SaveInstallInput): Promise<void> {
      const scopes = [...record.scopes]
      await db
        .insert(schema.slackInstallations)
        .values({
          teamId: record.teamId,
          botToken: record.botToken,
          botUserId: record.botUserId,
          scopes,
          installedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.slackInstallations.teamId,
          set: {
            botToken: record.botToken,
            botUserId: record.botUserId,
            scopes,
            installedAt: new Date(),
          },
        })
    },
  }
}

/**
 * Default Drizzle-backed store used by production code. Lazily resolves the
 * shared database client so importing this module never opens a connection.
 */
export function getDefaultInstallationStore(): InstallationStore {
  return createDrizzleInstallationStore(getDb())
}
