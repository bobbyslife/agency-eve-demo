/**
 * Request Lifecycle Manager.
 *
 * Owns Request creation, guarded status transitions, resumption by thread, and
 * audit logging. All slices that change Request status should call this module
 * instead of issuing direct SQL updates.
 *
 * The public API is the set of exported async functions at the bottom of this
 * file. They delegate to internal store-based implementations so that unit
 * tests can run against an in-memory store without a database.
 */

import { and, eq } from "drizzle-orm"
import { log } from "../audit/logger"
import type { Db } from "../db/client"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { ConflictError, InvalidStateTransitionError, NotFoundError } from "../shared/errors"
import type { Request, RequestId, RequestStatus, WorkspaceId } from "../shared/types"
import { RequestId as makeRequestId, WorkspaceId as makeWorkspaceId } from "../shared/types"
import { resumeRequest as resumeRequestWithStore } from "./resume"
import type { CreateRequestData, LifecycleStore } from "./store"
import { isValidTransition } from "./transitions"

export { isValidTransition }

/**
 * Map a raw Drizzle requests row to the shared `Request` type.
 *
 * The `context` column is stored as JSONB; we treat it as an opaque readonly
 * record when present.
 */
function rowToRequest(row: {
  id: string
  workspaceId: string
  channelId: string
  threadId: string
  status: RequestStatus
  context: unknown
  createdAt: Date
  updatedAt: Date
}): Request {
  const context = (row.context as Readonly<Record<string, unknown>> | undefined) ?? {}
  return {
    id: makeRequestId(row.id),
    workspaceId: makeWorkspaceId(row.workspaceId),
    channelId: row.channelId,
    threadId: row.threadId,
    status: row.status,
    context,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * Create a Drizzle-backed store for production use.
 *
 * The returned store implements the abstract `LifecycleStore` interface using
 * the provided Drizzle client. All reads and writes stay within that client.
 */
export function createDrizzleStore(db: Db): LifecycleStore {
  return {
    async createRequest(input: CreateRequestData): Promise<Request> {
      const rows = await db
        .insert(schema.requests)
        .values({
          workspaceId: input.workspaceId,
          channelId: input.channelId,
          threadId: input.threadId,
          status: "Mentioned",
          context: input.context ?? {},
        })
        .returning({
          id: schema.requests.id,
          workspaceId: schema.requests.workspaceId,
          channelId: schema.requests.channelId,
          threadId: schema.requests.threadId,
          status: schema.requests.status,
          context: schema.requests.context,
          createdAt: schema.requests.createdAt,
          updatedAt: schema.requests.updatedAt,
        })

      const row = rows[0]
      if (!row) {
        throw new Error("Failed to create Request")
      }

      return rowToRequest(row)
    },

    async findById(requestId: RequestId): Promise<Request | undefined> {
      const rows = await db
        .select()
        .from(schema.requests)
        .where(eq(schema.requests.id, requestId))
        .limit(1)

      const row = rows[0]
      return row ? rowToRequest(row) : undefined
    },

    async findByThread(
      workspaceId: WorkspaceId,
      channelId: string,
      threadId: string,
    ): Promise<Request | undefined> {
      const rows = await db
        .select()
        .from(schema.requests)
        .where(
          and(
            eq(schema.requests.workspaceId, workspaceId),
            eq(schema.requests.channelId, channelId),
            eq(schema.requests.threadId, threadId),
          ),
        )
        .limit(1)

      const row = rows[0]
      return row ? rowToRequest(row) : undefined
    },

    async updateStatus(requestId: RequestId, status: RequestStatus): Promise<void> {
      await db
        .update(schema.requests)
        .set({ status, updatedAt: new Date() })
        .where(eq(schema.requests.id, requestId))
    },

    async logActivity(
      actor: string,
      action: string,
      targetType: string,
      targetId: string,
      metadata?: Readonly<Record<string, unknown>>,
    ): Promise<void> {
      await log(actor, action, targetType, targetId, metadata)
    },
  }
}

/**
 * Public input for creating a Request.
 */
export interface CreateRequestInput {
  readonly workspaceId: WorkspaceId
  readonly channelId: string
  readonly threadId: string
  readonly userId: string
  readonly text: string
  readonly context?: Readonly<Record<string, unknown>>
}

async function createRequestWithStore(
  input: CreateRequestInput,
  store: LifecycleStore,
): Promise<RequestId> {
  const existing = await store.findByThread(input.workspaceId, input.channelId, input.threadId)
  if (existing) {
    throw new ConflictError("Request", existing.id, "A Request already exists for this thread")
  }

  const request = await store.createRequest({
    workspaceId: input.workspaceId,
    channelId: input.channelId,
    threadId: input.threadId,
    ...(input.context ? { context: input.context } : {}),
  })

  await store.logActivity(input.userId, "request.created", "request", request.id, {
    text: input.text,
  })

  return request.id
}

/**
 * Public input for transitioning a Request.
 */
export interface TransitionInput {
  readonly requestId: RequestId
  readonly from: RequestStatus
  readonly to: RequestStatus
  readonly actor: string
  readonly note?: string
}

async function transitionWithStore(input: TransitionInput, store: LifecycleStore): Promise<void> {
  if (!isValidTransition(input.from, input.to)) {
    throw new InvalidStateTransitionError(input.from, input.to, input.requestId)
  }

  const current = await store.findById(input.requestId)
  if (!current) {
    throw new NotFoundError("Request", input.requestId)
  }

  // Idempotent no-op: the Request is already in the target status.
  if (current.status === input.to) {
    return
  }

  if (current.status !== input.from) {
    throw new InvalidStateTransitionError(current.status, input.to, input.requestId)
  }

  await store.updateStatus(input.requestId, input.to)

  await store.logActivity(input.actor, "request.transition", "request", input.requestId, {
    from: input.from,
    to: input.to,
    note: input.note,
  })
}

async function getRequestByThreadWithStore(
  workspaceId: WorkspaceId,
  channelId: string,
  threadId: string,
  store: LifecycleStore,
): Promise<Request | undefined> {
  return store.findByThread(workspaceId, channelId, threadId)
}

async function getRequestByIdWithStore(
  requestId: RequestId,
  store: LifecycleStore,
): Promise<Request | undefined> {
  return store.findById(requestId)
}

/**
 * Factory for a lifecycle manager bound to a specific store.
 *
 * Tests use this with an in-memory store. Production code uses the default
 * exported functions below, which lazily create a Drizzle-backed store.
 */
export interface LifecycleManager {
  createRequest(input: CreateRequestInput): Promise<RequestId>
  getRequestById(requestId: RequestId): Promise<Request | undefined>
  transition(input: TransitionInput): Promise<void>
  getRequestByThread(
    workspaceId: WorkspaceId,
    channelId: string,
    threadId: string,
  ): Promise<Request | undefined>
  resumeRequest(requestId: RequestId): ReturnType<typeof resumeRequestWithStore>
}

export function createLifecycleManager(store: LifecycleStore): LifecycleManager {
  return {
    createRequest: (input) => createRequestWithStore(input, store),
    getRequestById: (requestId) => getRequestByIdWithStore(requestId, store),
    transition: (input) => transitionWithStore(input, store),
    getRequestByThread: (workspaceId, channelId, threadId) =>
      getRequestByThreadWithStore(workspaceId, channelId, threadId, store),
    resumeRequest: (requestId) => resumeRequestWithStore(store, requestId),
  }
}

function getDefaultStore(): LifecycleStore {
  return createDrizzleStore(getDb())
}

/**
 * Create a new Request in the `Mentioned` state and record an audit entry.
 */
export async function createRequest(input: CreateRequestInput): Promise<RequestId> {
  return createRequestWithStore(input, getDefaultStore())
}

/**
 * Find a Request by its primary key.
 */
export async function getRequestById(requestId: RequestId): Promise<Request | undefined> {
  return getRequestByIdWithStore(requestId, getDefaultStore())
}

/**
 * Transition a Request from one status to another.
 *
 * Validates the transition, verifies the current state matches `from`, updates
 * the row, and writes an audit entry. Re-applying an already-applied
 * transition is a no-op and does not corrupt state.
 */
export async function transition(input: TransitionInput): Promise<void> {
  return transitionWithStore(input, getDefaultStore())
}

/**
 * Find an active Request by its Slack thread coordinates.
 */
export async function getRequestByThread(
  workspaceId: WorkspaceId,
  channelId: string,
  threadId: string,
): Promise<Request | undefined> {
  return getRequestByThreadWithStore(workspaceId, channelId, threadId, getDefaultStore())
}

/**
 * Resume a Request by id, returning the current record and context.
 *
 * Used by Eve workflows to pick up a conversation after a restart or delay.
 */
export async function resumeRequest(
  requestId: RequestId,
): ReturnType<typeof resumeRequestWithStore> {
  return resumeRequestWithStore(getDefaultStore(), requestId)
}
