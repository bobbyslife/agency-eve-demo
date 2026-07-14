/**
 * Branded Slack install landing page.
 *
 * Rendered at `GET /slack/install`. Uses the shared Agency brand shell so the
 * OAuth flow feels like a continuation of the marketing site.
 */

import { esc, pageShell } from "../web/brand.js"

/**
 * Render the install landing page shown at `GET /slack/install`.
 *
 * `installUrl` is the Slack `oauth.v2.authorize` URL with scopes, redirect URI,
 * and a signed CSRF `state` already embedded.
 */
export function renderInstallPage(installUrl: string): string {
  return pageShell({
    title: "Agency · Add to Slack",
    content: `
      <div class="eyebrow" aria-hidden="true">✦ Add to Slack</div>
      <div class="badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </div>
      <h1>Add Agency to Slack</h1>
      <p class="lead">
        Turn informal client requests into structured Briefs and Quotes — right
        where your team already works.
      </p>
      <a class="cta" href="${esc(installUrl)}">
        Add to Slack <span class="arrow">→</span>
      </a>
      <p class="hint">Only workspace owners and admins can install apps.</p>
    `,
  })
}
