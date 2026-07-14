import { UnauthorizedActionError } from "../shared/errors"
import type { AdminResolver } from "./admin"
import { createAdminResolver, loadAdminIdentityConfig } from "./admin"

export interface PermissionsGuard {
  readonly isAdmin: (actor: string) => Promise<boolean>
  readonly requireAdmin: (actor: string) => Promise<void>
}

export function createPermissionsGuard(resolver: AdminResolver): PermissionsGuard {
  return {
    async isAdmin(actor: string): Promise<boolean> {
      return resolver.isAdmin(actor)
    },

    async requireAdmin(actor: string): Promise<void> {
      const allowed = await resolver.isAdmin(actor)
      if (!allowed) {
        throw new UnauthorizedActionError(actor, "admin.review")
      }
    },
  }
}

export function createDefaultPermissionsGuard(): PermissionsGuard {
  return createPermissionsGuard(createAdminResolver(loadAdminIdentityConfig()))
}
