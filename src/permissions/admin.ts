import { WebClient } from "@slack/web-api"
import { eq } from "drizzle-orm"
import { getDb } from "../db/client"
import { propagandaAdmins } from "../db/schema"
import { env } from "../env"

export interface AdminIdentityConfig {
  readonly adminUserIds: readonly string[]
  readonly adminUserGroupId: string | undefined
  readonly slackToken: string | undefined
}

export interface AdminResolver {
  readonly isAdmin: (userId: string) => Promise<boolean>
}

export interface AdminRecord {
  readonly id: string
  readonly userId: string
  readonly label: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface AdminStore {
  readonly listAdmins: () => Promise<readonly AdminRecord[]>
  readonly findAdminByUserId: (userId: string) => Promise<AdminRecord | undefined>
  readonly addAdmin: (actor: string, userId: string, label?: string) => Promise<string>
  readonly removeAdmin: (actor: string, userId: string) => Promise<void>
}

export class AdminIdentityError extends Error {
  readonly name = "AdminIdentityError"
}

export function loadAdminIdentityConfig(): AdminIdentityConfig {
  const raw = env.PROPAGANDA_ADMIN_USER_IDS ?? ""
  const adminUserIds = raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)

  return {
    adminUserIds,
    adminUserGroupId: env.PROPAGANDA_ADMIN_USER_GROUP_ID,
    slackToken: env.SLACK_BOT_TOKEN,
  }
}

async function fetchUserGroupMembers(token: string, groupId: string): Promise<readonly string[]> {
  const client = new WebClient(token)

  const response = await client.usergroups.users.list({ usergroup: groupId })
  if (!response.ok) {
    throw new AdminIdentityError(
      `Failed to fetch user group ${groupId}: ${JSON.stringify(response)}`,
    )
  }

  const users = response.users
  if (!Array.isArray(users)) {
    throw new AdminIdentityError(`User group ${groupId} returned no users`)
  }

  return users.filter((user): user is string => typeof user === "string")
}

export function createAdminResolver(config?: AdminIdentityConfig): AdminResolver {
  const resolved = config ?? loadAdminIdentityConfig()

  return {
    async isAdmin(userId: string): Promise<boolean> {
      if (resolved.adminUserIds.includes(userId)) {
        return true
      }

      if (resolved.adminUserGroupId) {
        if (!resolved.slackToken) {
          throw new AdminIdentityError(
            "PROPAGANDA_ADMIN_USER_GROUP_ID is set but SLACK_BOT_TOKEN is missing",
          )
        }
        const members = await fetchUserGroupMembers(resolved.slackToken, resolved.adminUserGroupId)
        return members.includes(userId)
      }

      return false
    },
  }
}

export function createDefaultAdminResolver(): AdminResolver {
  return createAdminResolver(loadAdminIdentityConfig())
}

export function createDbAdminStore(db = getDb()): AdminStore {
  return {
    async listAdmins(): Promise<readonly AdminRecord[]> {
      const rows = await db.select().from(propagandaAdmins)
      return rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        label: row.label ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }))
    },

    async findAdminByUserId(userId: string): Promise<AdminRecord | undefined> {
      const rows = await db
        .select()
        .from(propagandaAdmins)
        .where(eq(propagandaAdmins.userId, userId))
      const row = rows[0]
      if (!row) return undefined
      return {
        id: row.id,
        userId: row.userId,
        label: row.label ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }
    },

    async addAdmin(_actor: string, userId: string, label?: string): Promise<string> {
      const existing = await this.findAdminByUserId(userId)
      if (existing) {
        return existing.id
      }

      const values: { userId: string; label?: string | null } = { userId }
      if (label !== undefined) {
        values.label = label
      }

      const rows = await db
        .insert(propagandaAdmins)
        .values(values)
        .returning({ id: propagandaAdmins.id })

      const inserted = rows[0]
      if (!inserted) {
        throw new AdminIdentityError(`Failed to add admin ${userId}`)
      }
      return inserted.id
    },

    async removeAdmin(_actor: string, userId: string): Promise<void> {
      await db.delete(propagandaAdmins).where(eq(propagandaAdmins.userId, userId))
    },
  }
}

export function createCompositeAdminResolver(
  store: AdminStore,
  config?: AdminIdentityConfig,
): AdminResolver {
  const envResolver = createAdminResolver(config ?? loadAdminIdentityConfig())

  return {
    async isAdmin(userId: string): Promise<boolean> {
      const dbAdmin = await store.findAdminByUserId(userId)
      if (dbAdmin) {
        return true
      }

      return envResolver.isAdmin(userId)
    },
  }
}

export function createDefaultCompositeAdminResolver(): AdminResolver {
  return createCompositeAdminResolver(createDbAdminStore())
}
