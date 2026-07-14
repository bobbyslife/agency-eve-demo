import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import { verifySlackSignature } from "../../../src/slack/verify-signature"

/**
 * Slack's own documented signing example
 * (https://api.slack.com/authentication/verifying-requests-from-slack).
 * The timestamp is from 2018, so tests that exercise the HMAC pin `nowSeconds`
 * to that timestamp to keep the replay window from rejecting the known vector.
 */
const KNOWN = {
  signingSecret: "8f742231b10e8888abcd99yyyzzz85a5",
  timestamp: "1531420618",
  body: "token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c",
  signature: "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503",
} as const

function headersFor(timestamp: string, signature: string): Headers {
  return new Headers({
    "x-slack-request-timestamp": timestamp,
    "x-slack-signature": signature,
  })
}

describe("verifySlackSignature", () => {
  it("accepts Slack's documented known-vector signature", () => {
    const ok = verifySlackSignature(
      KNOWN.body,
      headersFor(KNOWN.timestamp, KNOWN.signature),
      KNOWN.signingSecret,
      {
        nowSeconds: Number(KNOWN.timestamp),
      },
    )
    expect(ok).toBe(true)
  })

  it("rejects a tampered body", () => {
    const ok = verifySlackSignature(
      `${KNOWN.body}&injected=1`,
      headersFor(KNOWN.timestamp, KNOWN.signature),
      KNOWN.signingSecret,
      { nowSeconds: Number(KNOWN.timestamp) },
    )
    expect(ok).toBe(false)
  })

  it("rejects the wrong signing secret", () => {
    const ok = verifySlackSignature(
      KNOWN.body,
      headersFor(KNOWN.timestamp, KNOWN.signature),
      "the-wrong-secret",
      { nowSeconds: Number(KNOWN.timestamp) },
    )
    expect(ok).toBe(false)
  })

  it("rejects a stale timestamp outside the replay window", () => {
    // Correctly-signed for its (old) timestamp, but far outside the 5-minute skew.
    const ok = verifySlackSignature(
      KNOWN.body,
      headersFor(KNOWN.timestamp, KNOWN.signature),
      KNOWN.signingSecret,
    )
    expect(ok).toBe(false)
  })

  it("rejects a timestamp that does not match the signed timestamp", () => {
    // Same signature, but the timestamp header is changed, so the recomputed
    // base string differs even though the request is recent.
    const recent = String(Math.floor(Date.now() / 1000))
    const ok = verifySlackSignature(
      KNOWN.body,
      headersFor(recent, KNOWN.signature),
      KNOWN.signingSecret,
    )
    expect(ok).toBe(false)
  })

  it("rejects when signature headers are missing", () => {
    expect(verifySlackSignature(KNOWN.body, new Headers(), KNOWN.signingSecret)).toBe(false)
  })

  it("rejects a malformed (non-numeric) timestamp", () => {
    const ok = verifySlackSignature(
      KNOWN.body,
      headersFor("not-a-number", KNOWN.signature),
      KNOWN.signingSecret,
    )
    expect(ok).toBe(false)
  })

  it("accepts a freshly computed signature within the window", () => {
    const secret = "test-signing-secret"
    const body = JSON.stringify({ type: "event_callback", event_id: "Ev1" })
    const timestamp = String(Math.floor(Date.now() / 1000))
    const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`

    expect(verifySlackSignature(body, headersFor(timestamp, signature), secret)).toBe(true)
  })
})
