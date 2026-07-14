import { describe, expect, it } from "vitest"
import {
  InvalidStateTransitionError,
  NotFoundError,
  UnauthorizedActionError,
} from "../../../src/shared/errors"

describe("AgencyError hierarchy", () => {
  it("InvalidStateTransitionError carries from/to statuses", () => {
    const error = new InvalidStateTransitionError("Mentioned", "Closed")
    expect(error.name).toBe("InvalidStateTransitionError")
    expect(error.from).toBe("Mentioned")
    expect(error.to).toBe("Closed")
    expect(error.message).toContain("Mentioned")
  })

  it("UnauthorizedActionError carries actor and action", () => {
    const error = new UnauthorizedActionError("U-123", "approve.quote")
    expect(error.name).toBe("UnauthorizedActionError")
    expect(error.actor).toBe("U-123")
    expect(error.action).toBe("approve.quote")
  })

  it("NotFoundError carries entity type and id", () => {
    const error = new NotFoundError("Request", "req-123")
    expect(error.name).toBe("NotFoundError")
    expect(error.entityType).toBe("Request")
    expect(error.entityId).toBe("req-123")
  })
})
