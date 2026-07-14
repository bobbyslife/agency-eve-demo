/**
 * Public entry point for Slack install-flow pages.
 *
 * Re-exports the install landing page and OAuth callback page renderers so
 * channel routes can import from one stable path.
 */

import { renderInstallPage } from "./install-page.js"
import { buildInstallUrl } from "./oauth.js"
import { issueState } from "./oauth-state.js"

export { renderCallbackPage } from "./callback-page.js"
export { renderInstallPage } from "./install-page.js"

/**
 * Build the complete install landing page HTML with a fresh signed CSRF state.
 *
 * Kept for callers that want to generate both the signed state and the page in
 * one step (e.g. the root web route or tests).
 */
export function buildInstallLandingPage(signingSecret: string): string {
  const state = issueState(signingSecret, crypto.randomUUID(), Date.now())
  return renderInstallPage(buildInstallUrl(state))
}
