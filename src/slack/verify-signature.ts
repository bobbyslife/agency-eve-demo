/**
 * Slack inbound-webhook signature verification (ADR-0007).
 *
 * The self-owned app owns its own `SLACK_SIGNING_SECRET`, so this module
 * recomputes Slack's v0 HMAC over the raw request body and compares it against
 * the `X-Slack-Signature` header in constant time. It also enforces a timestamp
 * window to foil replay attacks. This is the deep "signature verifier" seam: it
 * hides Slack's signing scheme behind a single boolean predicate so the channel
 * route can reject tampered or stale requests before any work happens.
 *
 * Adapted from eve's `verifySlackRequest` (packages/eve/.../slack/verify.ts),
 * reduced to the HMAC path Agency needs (no pluggable Connect/OIDC verifier).
 */

import { createHmac, timingSafeEqual } from "node:crypto"

/** Default replay window: reject requests whose timestamp is more than 5 minutes off. */
const DEFAULT_MAX_SKEW_SECONDS = 60 * 5

/** Optional knobs for {@link verifySlackSignature}, mainly for deterministic tests. */
export interface VerifySlackSignatureOptions {
  /** Max allowed clock skew, in seconds. Defaults to 5 minutes. */
  readonly maxSkewSeconds?: number
  /** Override "now" (seconds since epoch). Defaults to the wall clock. */
  readonly nowSeconds?: number
}

/**
 * Headers accessor accepted by {@link verifySlackSignature}.
 *
 * A standard `Headers` object satisfies this, so the channel route can pass
 * `request.headers` straight through; tests can pass a `new Headers({...})`.
 */
export type HeaderGetter = Pick<Headers, "get">

/**
 * Verify a Slack inbound request's v0 signature and timestamp.
 *
 * Returns `true` only when the `X-Slack-Signature` header matches the HMAC of
 * `v0:<timestamp>:<rawBody>` keyed by `signingSecret`, and the timestamp is
 * within the allowed skew. A missing header, malformed timestamp, stale
 * timestamp, tampered body, or wrong secret all return `false` — the caller
 * responds 401 and never processes the request.
 */
export function verifySlackSignature(
  rawBody: string,
  headers: HeaderGetter,
  signingSecret: string,
  options: VerifySlackSignatureOptions = {},
): boolean {
  if (!signingSecret) {
    return false
  }

  const timestampHeader = headers.get("x-slack-request-timestamp") ?? ""
  const signatureHeader = headers.get("x-slack-signature") ?? ""
  if (!timestampHeader || !signatureHeader) {
    return false
  }

  const timestamp = Number(timestampHeader)
  if (!Number.isFinite(timestamp)) {
    return false
  }

  const maxSkew = options.maxSkewSeconds ?? DEFAULT_MAX_SKEW_SECONDS
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (Math.abs(now - timestamp) > maxSkew) {
    return false
  }

  const base = `v0:${timestampHeader}:${rawBody}`
  const expected = `v0=${createHmac("sha256", signingSecret).update(base).digest("hex")}`
  return constantTimeCompare(expected, signatureHeader)
}

/** Length-checked, constant-time string comparison. */
function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b))
  } catch {
    return false
  }
}
