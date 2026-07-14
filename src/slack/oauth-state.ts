/**
 * OAuth `state` issuing and verification for the self-owned Slack install flow.
 *
 * The install redirect (`GET /slack/install`) mints a `state` value that Slack
 * echoes back on the callback. Validating it on the callback is what stops a
 * forged authorization from binding an attacker-chosen workspace (CSRF).
 *
 * The token is **stateless**: a base64url payload (`{ nonce, issuedAt }`) plus an
 * HMAC-SHA256 signature over that payload. The callback can therefore verify a
 * `state` it issued — and reject anything it did not — without a server-side
 * session store, which suits the serverless runtime. A short max age bounds the
 * replay window.
 */

import { createHmac, timingSafeEqual } from "node:crypto"

/** Default acceptance window for an issued `state`, in milliseconds. */
export const DEFAULT_STATE_MAX_AGE_MS = 10 * 60 * 1000

interface StatePayload {
  /** Random nonce, so two states issued in the same millisecond still differ. */
  readonly n: string
  /** Issue time (epoch ms), used to enforce {@link DEFAULT_STATE_MAX_AGE_MS}. */
  readonly t: number
}

/** HMAC-SHA256 of `data` under `secret`, base64url-encoded. */
function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url")
}

/**
 * Issue a signed `state` token binding a random `nonce` and `issuedAtMs`.
 *
 * The caller supplies the nonce and clock so the function stays pure and
 * trivially testable; production code passes `crypto.randomUUID()` and
 * `Date.now()`.
 */
export function issueState(secret: string, nonce: string, issuedAtMs: number): string {
  const encoded = Buffer.from(
    JSON.stringify({ n: nonce, t: issuedAtMs } satisfies StatePayload),
  ).toString("base64url")
  return `${encoded}.${sign(encoded, secret)}`
}

/**
 * Verify a `state` token: the signature must match (constant-time) and the
 * payload must be no older than `maxAgeMs`. Returns `false` for any malformed,
 * tampered, expired, or future-dated token rather than throwing.
 */
export function verifyState(
  state: string,
  secret: string,
  nowMs: number,
  maxAgeMs: number = DEFAULT_STATE_MAX_AGE_MS,
): boolean {
  const dot = state.indexOf(".")
  if (dot <= 0 || dot === state.length - 1) {
    return false
  }

  const encoded = state.slice(0, dot)
  const signature = state.slice(dot + 1)

  const expected = sign(encoded, secret)
  const signatureBuffer = Buffer.from(signature)
  const expectedBuffer = Buffer.from(expected)
  if (signatureBuffer.length !== expectedBuffer.length) {
    return false
  }
  if (!timingSafeEqual(signatureBuffer, expectedBuffer)) {
    return false
  }

  let payload: StatePayload
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as StatePayload
  } catch {
    return false
  }

  if (typeof payload.t !== "number" || !Number.isFinite(payload.t)) {
    return false
  }

  const age = nowMs - payload.t
  return age >= 0 && age <= maxAgeMs
}
