/**
 * Public Quote page link.
 *
 * The Quote page (rendered by `agent/channels/web.ts` at `/q/:quoteId`) is the
 * client-facing replacement for the Quote PDF: instead of attaching a generated
 * file, every surface — the admin review thread, the `/quote` picker, and the
 * client delivery message — links to this page. This module is the single place
 * that builds that link so the path can never drift between surfaces.
 *
 * The link must be a stable, externally reachable origin. We prefer an explicit
 * `QUOTE_PUBLIC_BASE_URL` override, then the Vercel production host
 * (`VERCEL_PROJECT_PRODUCTION_URL`, the stable per-project domain — not the
 * per-deployment `VERCEL_URL`, which changes every push and would rot in a
 * client's inbox), then `VERCEL_URL` as a last network-reachable resort, and
 * finally localhost for local dev. This mirrors `resolveEveHost()` but keeps the
 * client-facing origin its own knob, decoupled from the Eve backend host.
 */

import { env } from "../../env"

/** Path segment for the public Quote page. Used to build both the link and the route. */
export function quotePagePath(quoteId: string): string {
  return `/q/${quoteId}`
}

/**
 * Resolve the public origin (scheme + host, no trailing slash) the Quote page is
 * served from. See the module docstring for the precedence and why.
 */
export function quotePageBaseUrl(
  envVars: {
    readonly QUOTE_PUBLIC_BASE_URL?: string | undefined
    readonly VERCEL_PROJECT_PRODUCTION_URL?: string | undefined
    readonly VERCEL_URL?: string | undefined
  } = env,
): string {
  if (envVars.QUOTE_PUBLIC_BASE_URL) {
    return stripTrailingSlash(envVars.QUOTE_PUBLIC_BASE_URL)
  }
  if (envVars.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${envVars.VERCEL_PROJECT_PRODUCTION_URL}`
  }
  if (envVars.VERCEL_URL) {
    return `https://${envVars.VERCEL_URL}`
  }
  return "http://localhost:3000"
}

/** Build the absolute, shareable URL for a Quote's public page. */
export function quotePageUrl(
  quoteId: string,
  envVars?: Parameters<typeof quotePageBaseUrl>[0],
): string {
  return `${quotePageBaseUrl(envVars)}${quotePagePath(quoteId)}`
}

/** Path of the dynamic OG (social preview) image for a Quote's page. */
export function quotePageOgPath(quoteId: string): string {
  return `${quotePagePath(quoteId)}/og.png`
}

/** Build the absolute URL of the dynamic OG image for a Quote's page. */
export function quotePageOgUrl(
  quoteId: string,
  envVars?: Parameters<typeof quotePageBaseUrl>[0],
): string {
  return `${quotePageBaseUrl(envVars)}${quotePageOgPath(quoteId)}`
}

function stripTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value
}
