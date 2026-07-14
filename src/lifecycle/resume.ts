/**
 * Request resumption logic.
 *
 * Eve workflows call `resumeRequest` to pick up a conversation after a delay,
 * crash, or deployment. It returns the current status plus any context that
 * the workflow previously stored, without interpreting the context contents.
 */

import { NotFoundError } from "../shared/errors"
import type { RequestId, RequestStatus, WorkspaceId } from "../shared/types"
import type { LifecycleStore } from "./store"

export interface ResumeResult {
  readonly requestId: RequestId
  readonly status: RequestStatus
  readonly context: Readonly<Record<string, unknown>>
  readonly workspaceId: WorkspaceId
  readonly channelId: string
  readonly threadId: string
}

/**
 * Resume a Request by id.
 *
 * Returns the current status and resumption context so an Eve workflow can
 * continue from the right place. Throws `NotFoundError` if the Request does
 * not exist.
 */
export async function resumeRequest(
  store: LifecycleStore,
  requestId: RequestId,
): Promise<ResumeResult> {
  const request = await store.findById(requestId)
  if (!request) {
    throw new NotFoundError("Request", requestId)
  }

  return {
    requestId: request.id,
    status: request.status,
    context: request.context ?? {},
    workspaceId: request.workspaceId,
    channelId: request.channelId,
    threadId: request.threadId,
  }
}
