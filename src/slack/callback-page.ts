/**
 * Branded Slack OAuth callback page.
 *
 * Rendered at `GET /slack/oauth/callback`. Shows a success state after the app
 * is installed, or an error state if the OAuth flow failed.
 */

import { pageShell } from "../web/brand.js"

/**
 * Render the OAuth callback page shown at `GET /slack/oauth/callback`.
 *
 * `success` toggles between the "installed" state and the error state.
 */
export function renderCallbackPage(success: boolean): string {
  return pageShell({
    title: success ? "Agency · Installed" : "Agency · Install failed",
    bodyClass: success ? undefined : "error",
    content: `
      <!-- Success -->
      <div class="success-only">
        <div class="eyebrow" aria-hidden="true">✦ Installed</div>
        <div class="badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <h1>You're all set</h1>
        <p class="lead">
          Agency is now connected to your Slack workspace. Mention
          <strong>@Agency</strong> in any channel to kick off a request.
        </p>
        <a class="cta" href="slack://open">
          Return to Slack <span class="arrow">→</span>
        </a>
        <p class="hint">You can safely close this tab.</p>
      </div>

      <!-- Error -->
      <div class="error-only">
        <div class="eyebrow" aria-hidden="true">✦ Install failed</div>
        <div class="badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </div>
        <h1>Something went wrong</h1>
        <p class="lead">
          We couldn't finish connecting Agency to your workspace. Please head
          back and try installing again.
        </p>
        <p class="hint">If this keeps happening, reach out to your Agency contact.</p>
      </div>
    `,
  })
}
