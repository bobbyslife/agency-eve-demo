/**
 * Shared brand shell and CSS tokens for Agency marketing/install pages.
 *
 * Extracted from the live Agency landing page and documented in DESIGN.md.
 * All colors, spacing, typography, and components trace back to that file.
 */

/** Escape a string for safe interpolation into HTML text or a double-quoted attribute. */
export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** CSS custom properties and reset shared by every branded page. */
export function brandStyles(): string {
  return `
    :root {
      --paper: #fbf8ef;
      --paper-2: #f2eee4;
      --ink: #171612;
      --muted: #5d584d;
      --soft: #e9e2d6;
      --green: #cce69d;
      --blue: #329dff;
      --orange: #dd7a28;
      --lav: #c8b0de;
      --yellow: #f6d665;
      --red: #d94f4d;
      --brown: #3a1e28;
      --shadow: 0 18px 45px rgba(43, 35, 21, .13), 0 3px 10px rgba(43, 35, 21, .1);
      --inset: inset 0 1px 0 rgba(255, 255, 255, .6), 0 2px 6px rgba(39, 30, 12, .14);
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      min-height: 100%;
    }

    body {
      background: var(--paper);
      color: var(--ink);
      font-family: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
  `
}

/** Google Fonts link for Inter (weights 500–900). */
export function brandFontLink(): string {
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800;900&display=swap" rel="stylesheet">`
}

/** Agency wordmark: yellow circle mark + "Agency" text. */
export function wordmark(): string {
  return `<a class="wordmark" href="/" aria-label="Agency home">
    <span class="mark">
      <svg viewBox="0 0 32 32" fill="none"><path d="M16 3v26M3 16h26M7.5 7.5l17 17M24.5 7.5l-17 17" stroke="#171612" stroke-width="3" stroke-linecap="round"/></svg>
    </span>
    Agency
  </a>`
}

/**
 * Minimal branded shell for focused install/callback pages.
 *
 * Uses the same paper background, Inter type, and card language as the
 * marketing landing page, but keeps the layout tight for a single action.
 */
export function pageShell(options: {
  readonly title: string
  readonly bodyClass?: string | undefined
  readonly content: string
}): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${esc(options.title)}</title>
    ${brandFontLink()}
    <style>
      ${brandStyles()}

      .page {
        min-height: 100dvh;
        display: flex;
        flex-direction: column;
        padding: 24px;
        position: relative;
        overflow: hidden;
      }

      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        max-width: 1160px;
        width: 100%;
        margin: 0 auto 64px;
      }

      .wordmark {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        font-weight: 900;
        font-size: 24px;
        letter-spacing: -0.05em;
        color: var(--ink);
        text-decoration: none;
      }

      .wordmark .mark {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: var(--yellow);
        display: grid;
        place-items: center;
        box-shadow: var(--inset);
      }

      .wordmark .mark svg {
        width: 22px;
        height: 22px;
      }

      main {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .card {
        width: 100%;
        max-width: 440px;
        background: var(--paper-2);
        border-radius: 46px;
        padding: 48px 40px 36px;
        text-align: center;
        box-shadow: var(--inset);
        position: relative;
        z-index: 1;
      }

      .eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: rgba(255, 255, 255, 0.7);
        border: 1px solid rgba(0, 0, 0, 0.06);
        border-radius: 999px;
        padding: 8px 14px;
        font-size: 13px;
        font-weight: 900;
        color: var(--muted);
        margin-bottom: 28px;
      }

      .badge {
        width: 72px;
        height: 72px;
        margin: 0 auto 24px;
        border-radius: 50%;
        background: var(--green);
        color: var(--ink);
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: var(--inset);
      }

      .badge svg {
        width: 32px;
        height: 32px;
      }

      h1 {
        font-size: 32px;
        line-height: 0.95;
        margin: 0 0 14px;
        font-weight: 900;
        letter-spacing: -0.04em;
      }

      p.lead {
        font-size: 17px;
        line-height: 1.45;
        color: var(--muted);
        margin: 0 auto 28px;
        max-width: 320px;
        font-weight: 700;
      }

      .cta {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: var(--green);
        color: var(--ink);
        text-decoration: none;
        font-size: 18px;
        font-weight: 900;
        padding: 17px 27px;
        border-radius: 999px;
        box-shadow: 0 10px 20px rgba(112, 137, 64, .18), var(--inset);
        transition: transform 0.12s ease, opacity 0.12s ease;
      }

      .cta:hover {
        transform: translateY(-1px);
        opacity: 0.92;
      }

      .cta .arrow {
        transition: transform 0.16s ease;
      }

      .cta:hover .arrow {
        transform: translateX(3px);
      }

      .hint {
        margin: 18px 0 0;
        font-size: 13px;
        color: var(--muted);
        font-weight: 700;
      }

      footer {
        max-width: 1160px;
        width: 100%;
        margin: 64px auto 0;
        font-size: 11px;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--muted);
        text-align: center;
      }

      footer .by {
        color: var(--ink);
        font-weight: 800;
      }

      /* Error state — add class="error" to <body> to surface it */
      body.error .badge {
        background: var(--red);
        color: var(--paper);
      }

      body.error .success-only { display: none; }
      .error-only { display: none; }
      body.error .error-only { display: block; }
      body.error .cta { display: none; }

      @media (max-width: 480px) {
        .page { padding: 20px; }
        header { margin-bottom: 40px; }
        .card { padding: 36px 26px 28px; border-radius: 36px; }
        h1 { font-size: 28px; }
        .cta { font-size: 16px; padding: 15px 22px; }
        footer { margin-top: 40px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .cta, .cta .arrow { transition: none; }
      }
    </style>
  </head>
  <body${options.bodyClass ? ` class="${esc(options.bodyClass)}"` : ""}>
    <div class="page">
      <header>
        ${wordmark()}
      </header>

      <main>
        <div class="card">
          ${options.content}
        </div>
      </main>

      <footer>Built by <span class="by">PROPAGANDA</span></footer>
    </div>
  </body>
</html>
`
}
