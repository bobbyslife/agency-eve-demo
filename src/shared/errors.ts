import type { RequestId, RequestStatus } from "./types"

/**
 * Base error for all Agency domain failures.
 *
 * All custom errors extend this so that HTTP handlers and Eve channels can
 * distinguish Agency errors from unexpected runtime errors.
 */
export class AgencyError extends Error {
  readonly name: string = "AgencyError"
}

/**
 * Thrown when a Request state transition violates the lifecycle rules.
 *
 * Callers can inspect `from` and `to` to return a helpful message.
 */
export class InvalidStateTransitionError extends AgencyError {
  readonly name: string = "InvalidStateTransitionError"

  constructor(
    readonly from: RequestStatus,
    readonly to: RequestStatus,
    readonly requestId?: RequestId,
  ) {
    super(`Cannot transition Request ${requestId ?? "unknown"} from "${from}" to "${to}"`)
  }
}

/**
 * Thrown when an admin acts on a review message whose Request has already left
 * `InternalReview` — e.g. a second Approve click after the quote was sent, or
 * two admins acting on the same thread. The review buttons are stale; this is a
 * safe no-op, not a server fault, so handlers should inform the admin rather
 * than surface a failure.
 */
export class StaleReviewActionError extends AgencyError {
  readonly name: string = "StaleReviewActionError"

  constructor(
    readonly action: string,
    readonly currentStatus: RequestStatus,
    readonly requestId?: RequestId,
  ) {
    super(
      `Review action "${action}" ignored: Request ${requestId ?? "unknown"} is already "${currentStatus}", no longer awaiting review`,
    )
  }
}

/**
 * Thrown when an actor attempts an action they are not authorized to perform.
 */
export class UnauthorizedActionError extends AgencyError {
  readonly name: string = "UnauthorizedActionError"

  constructor(
    readonly actor: string,
    readonly action: string,
  ) {
    super(`Actor "${actor}" is not authorized to perform "${action}"`)
  }
}

/**
 * Thrown when a referenced entity does not exist.
 */
export class NotFoundError extends AgencyError {
  readonly name: string = "NotFoundError"

  constructor(
    readonly entityType: string,
    readonly entityId: string,
  ) {
    super(`${entityType} "${entityId}" not found`)
  }
}

/**
 * Thrown when an operation would create a conflicting or duplicate record.
 */
export class ConflictError extends AgencyError {
  readonly name: string = "ConflictError"

  constructor(
    readonly entityType: string,
    readonly entityId: string,
    readonly reason: string,
  ) {
    super(`${entityType} "${entityId}" conflict: ${reason}`)
  }
}

/**
 * Thrown when input fails domain-level validation.
 *
 * Prefer Zod for boundary parsing; use this for deeper domain invariants.
 */
export class ValidationError extends AgencyError {
  readonly name: string = "ValidationError"

  constructor(
    readonly field: string,
    readonly issue: string,
  ) {
    super(`Validation failed for "${field}": ${issue}`)
  }
}
