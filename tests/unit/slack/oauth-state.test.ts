import { describe, expect, it } from "vitest"
import { DEFAULT_STATE_MAX_AGE_MS, issueState, verifyState } from "../../../src/slack/oauth-state"

const SECRET = "test-signing-secret"
const NONCE = "11111111-2222-3333-4444-555555555555"
const ISSUED_AT = 1_710_000_000_000

describe("oauth-state", () => {
  it("verifies a freshly issued state", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    expect(verifyState(state, SECRET, ISSUED_AT)).toBe(true)
  })

  it("accepts a state within the max age window", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    expect(verifyState(state, SECRET, ISSUED_AT + DEFAULT_STATE_MAX_AGE_MS)).toBe(true)
  })

  it("rejects a state older than the max age", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    expect(verifyState(state, SECRET, ISSUED_AT + DEFAULT_STATE_MAX_AGE_MS + 1)).toBe(false)
  })

  it("rejects a future-dated state (clock skew / forged issue time)", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    expect(verifyState(state, SECRET, ISSUED_AT - 1)).toBe(false)
  })

  it("rejects a state signed with a different secret", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    expect(verifyState(state, "other-secret", ISSUED_AT)).toBe(false)
  })

  it("rejects a tampered payload", () => {
    const state = issueState(SECRET, NONCE, ISSUED_AT)
    const [, signature] = state.split(".")
    const forgedPayload = Buffer.from(JSON.stringify({ n: NONCE, t: ISSUED_AT })).toString(
      "base64url",
    )
    const tampered = `${forgedPayload}X.${signature}`
    expect(verifyState(tampered, SECRET, ISSUED_AT)).toBe(false)
  })

  it("rejects malformed tokens", () => {
    expect(verifyState("", SECRET, ISSUED_AT)).toBe(false)
    expect(verifyState("no-dot", SECRET, ISSUED_AT)).toBe(false)
    expect(verifyState(".sig", SECRET, ISSUED_AT)).toBe(false)
    expect(verifyState("payload.", SECRET, ISSUED_AT)).toBe(false)
  })

  it("issues distinct tokens for distinct nonces", () => {
    const a = issueState(SECRET, "nonce-a", ISSUED_AT)
    const b = issueState(SECRET, "nonce-b", ISSUED_AT)
    expect(a).not.toEqual(b)
  })
})
