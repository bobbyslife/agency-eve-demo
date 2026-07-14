import type { CreateRequestData, LifecycleStore } from "../../src/lifecycle/store"
import type {
  ActivityId,
  Request,
  RequestId,
  RequestStatus,
  WorkspaceId,
} from "../../src/shared/types"
import {
  ActivityId as makeActivityId,
  RequestId as makeRequestId,
  WorkspaceId as makeWorkspaceId,
} from "../../src/shared/types"

export interface FakeActivity {
  readonly id: ActivityId
  readonly requestId: string | null
  readonly actor: string
  readonly action: string
  readonly targetType: string
  readonly targetId: string
  readonly metadata: Readonly<Record<string, unknown>>
  readonly createdAt: Date
}

export interface FakeStoreResult {
  readonly store: LifecycleStore
  readonly requests: Request[]
  readonly activities: FakeActivity[]
}

/**
 * Create an in-memory LifecycleStore for unit tests.
 *
 * The store keeps requests and activities in plain arrays. IDs are assigned
 * deterministically so assertions stay readable. The returned `requests` and
 * `activities` arrays are the source of truth used by the store.
 */
export function createFakeStore(initialRequests: Request[] = []): FakeStoreResult {
  let requestCounter = 0
  let activityCounter = 0
  const requests: Request[] = initialRequests.map((r) => ({ ...r }))
  const activities: FakeActivity[] = []

  const store: LifecycleStore = {
    async createRequest(input: CreateRequestData): Promise<Request> {
      requestCounter++
      const now = new Date()
      const request: Request = {
        id: makeRequestId(`req-${requestCounter}`),
        workspaceId: input.workspaceId,
        channelId: input.channelId,
        threadId: input.threadId,
        status: "Mentioned",
        context: input.context ? { ...input.context } : {},
        createdAt: now,
        updatedAt: now,
      }
      requests.push(request)
      return request
    },

    async findById(requestId: RequestId): Promise<Request | undefined> {
      return requests.find((r) => r.id === requestId)
    },

    async findByThread(
      workspaceId: WorkspaceId,
      channelId: string,
      threadId: string,
    ): Promise<Request | undefined> {
      return requests.find(
        (r) =>
          r.workspaceId === workspaceId && r.channelId === channelId && r.threadId === threadId,
      )
    },

    async updateStatus(requestId: RequestId, status: RequestStatus): Promise<void> {
      const request = requests.find((r) => r.id === requestId)
      if (!request) {
        throw new Error(`Request ${requestId} not found`)
      }
      Object.assign(request, { status, updatedAt: new Date() })
    },

    async logActivity(
      actor: string,
      action: string,
      targetType: string,
      targetId: string,
      metadata?: Readonly<Record<string, unknown>>,
    ): Promise<void> {
      activityCounter++
      activities.push({
        id: makeActivityId(`act-${activityCounter}`),
        requestId: targetType === "request" ? targetId : null,
        actor,
        action,
        targetType,
        targetId,
        metadata: metadata ?? {},
        createdAt: new Date(),
      })
    },
  }

  return { store, requests, activities }
}

/**
 * Create the common test IDs used across lifecycle tests.
 */
export function makeTestIds() {
  return {
    workspaceId: makeWorkspaceId("W-123"),
    channelId: "C-123",
    threadId: "T-123",
    userId: "U-123",
  }
}
