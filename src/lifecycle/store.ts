/**
 * Abstract store for the Request Lifecycle Manager.
 *
 * The lifecycle manager is intentionally decoupled from Drizzle specifics.
 * Production code supplies a Drizzle-backed store; tests supply an in-memory
 * store so they can run without a database.
 */

import type { Request, RequestId, RequestStatus, WorkspaceId } from "../shared/types"

export interface CreateRequestData {
  readonly workspaceId: WorkspaceId
  readonly channelId: string
  readonly threadId: string
  readonly context?: Readonly<Record<string, unknown>>
}

export interface LifecycleStore {
  /**
   * Persist a new Request and return the created record.
   *
   * The store is responsible for assigning an ID and initial `createdAt`/
   * `updatedAt` timestamps. The returned Request must have status `Mentioned`.
   */
  createRequest(input: CreateRequestData): Promise<Request>

  /** Find a Request by its primary key. */
  findById(requestId: RequestId): Promise<Request | undefined>

  /** Find a Request by its Slack thread coordinates. */
  findByThread(
    workspaceId: WorkspaceId,
    channelId: string,
    threadId: string,
  ): Promise<Request | undefined>

  /** Update the status and `updatedAt` timestamp of a Request. */
  updateStatus(requestId: RequestId, status: RequestStatus): Promise<void>

  /** Append an audit log entry for a domain action. */
  logActivity(
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ): Promise<void>
}
