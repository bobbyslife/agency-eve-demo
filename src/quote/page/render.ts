/**
 * Quote page renderer.
 *
 * Builds a self-contained, client-facing HTML page for a Quote — the public
 * replacement for the Quote PDF. Unlike the PDF (an LLM-formatted static
 * document rendered through a headless browser), this is a deterministic,
 * hand-built template: same coral-forward Propaganda identity, but interactive
 * at the layout level and instant to render (no LLM, no sandbox, no Blob).
 *
 * The single signature element is the **tier rail**: the three pricing options
 * are selectable cards, and selecting one elevates its card and updates a sticky
 * CTA bar at the foot of the page with that option's price and a "book a call"
 * link (Cal.com). Everything else stays quiet so the rail is the memorable part.
 *
 * Like the PDF, the page is strictly client-facing: it renders only the work and
 * the prices (scope + tiers), never the internal `assumptions` / `uncertainty`
 * that live on the Quote for admins.
 *
 * All interpolated values are HTML-escaped — the page is public and the quote
 * text is admin/LLM-authored, so it must never be able to inject markup.
 */

import type { Quote, QuoteTier } from "../../shared/types"
import { buildQuotePageMeta, renderQuotePageMetaTags } from "./meta"

export interface RenderQuotePageInput {
  readonly quote: Quote
  /** Client/company name for the header eyebrow, when resolvable. */
  readonly clientName?: string | undefined
  /** Cal.com (or other) scheduling link for the CTA. Omitted → in-thread fallback copy. */
  readonly bookingUrl?: string | undefined
}

/** Escape a string for safe interpolation into HTML text or a double-quoted attribute. */
function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/**
 * Client-facing pricing options for the page. Falls back to a single tier built
 * from the Quote's scope/price/timeline when none were derived, so the rail
 * always renders at least one option (mirrors the PDF's `resolveTiers`).
 */
function resolveTiers(quote: Quote): readonly QuoteTier[] {
  if (quote.tiers.length > 0) {
    return quote.tiers
  }
  return [
    {
      name: "Proposed scope",
      summary: quote.scope,
      deliverables: [quote.scope],
      price: quote.price,
      timeline: quote.timeline,
    },
  ]
}

function renderTierCard(tier: QuoteTier, index: number, selected: boolean): string {
  const deliverables = tier.deliverables.length
    ? tier.deliverables.map((d) => `<li>${esc(d)}</li>`).join("")
    : `<li>${esc(tier.summary)}</li>`

  return `
        <button
          type="button"
          class="tier${selected ? " is-selected" : ""}"
          role="radio"
          aria-checked="${selected ? "true" : "false"}"
          data-tier-index="${index}"
          data-tier-name="${esc(tier.name)}"
          data-tier-price="${esc(tier.price)}"
        >
          <span class="tier-badge" aria-hidden="true">✓</span>
          <h3 class="tier-name">${esc(tier.name)}</h3>
          <p class="tier-summary">${esc(tier.summary)}</p>
          <p class="tier-price">${esc(tier.price)}</p>
          <p class="tier-timeline">${esc(tier.timeline)}</p>
          <ul class="tier-deliverables">${deliverables}</ul>
        </button>`
}

/**
 * Render the full public Quote page as a single self-contained HTML document.
 */
export function renderQuotePage(input: RenderQuotePageInput): string {
  const { quote, clientName, bookingUrl } = input
  const tiers = resolveTiers(quote)
  // The page opens with the most complete option preselected (tiers are ordered
  // highest → lowest), so the sticky CTA shows the headline price first.
  const firstTier = tiers[0]

  const eyebrow = clientName ? `Proposal for ${esc(clientName)}` : "Proposal"

  const metaTags = renderQuotePageMetaTags(buildQuotePageMeta(quote, clientName))

  const cta = bookingUrl
    ? `<a class="cta-button" href="${esc(bookingUrl)}" target="_blank" rel="noopener noreferrer">Book a call with Bobby →</a>`
    : `<span class="cta-note">Reply in your Slack thread and we'll set up a time with Bobby.</span>`

  const ctaPriceLine = firstTier
    ? `<span class="cta-tier" id="cta-tier">Talk through the <strong>${esc(firstTier.name)}</strong> option — <strong>${esc(firstTier.price)}</strong></span>`
    : ""

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Quote from Propaganda</title>
  ${metaTags}
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Sora:wght@300;400;500;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --coral: #FF6B4A;
      --coral-deep: #E85A3A;
      --coral-soft: #FFE8E3;
      --bg: #FDF8F6;
      --ink: #1A1A1A;
      --muted: #6B6B6B;
      --paper: #FFFFFF;
      --line: rgba(26, 26, 26, 0.08);
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      font-family: "Sora", system-ui, sans-serif;
      color: var(--ink);
      line-height: 1.6;
      margin: 0;
      background: var(--bg);
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
      /* room for the sticky CTA bar (raised on small screens where it stacks) */
      padding-bottom: 140px;
    }
    .wrap { max-width: 880px; margin: 0 auto; padding: 0 24px; }

    /* ── Header ─────────────────────────────────────────────── */
    .topbar {
      position: relative;
      padding: 28px 0 0;
      overflow: hidden;
    }
    .topbar::before {
      content: "";
      position: absolute;
      top: -220px; right: -160px;
      width: 560px; height: 560px;
      background: radial-gradient(circle, rgba(255,107,74,0.20) 0%, rgba(255,107,74,0) 70%);
      border-radius: 50%;
      z-index: 0;
      pointer-events: none;
    }
    .brand {
      position: relative; z-index: 1;
      font-family: "Syne", sans-serif;
      font-weight: 800;
      font-size: 22px;
      letter-spacing: -0.03em;
      margin: 0;
    }
    .brand span { color: var(--coral); }

    .hero { position: relative; z-index: 1; padding: 56px 0 40px; }
    .eyebrow {
      font-family: "Syne", sans-serif;
      font-size: 13px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      color: var(--coral-deep);
      margin: 0 0 18px;
    }
    .hero h1 {
      font-family: "Syne", sans-serif;
      font-weight: 800;
      font-size: clamp(34px, 6vw, 56px);
      line-height: 1.04;
      letter-spacing: -0.03em;
      margin: 0 0 24px;
    }
    .scope {
      font-size: clamp(17px, 2.4vw, 20px);
      color: #333;
      max-width: 62ch;
      margin: 0;
    }

    /* ── Tier rail (signature) ──────────────────────────────── */
    .rail-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px 16px;
      margin: 8px 0 20px;
      padding-top: 32px;
      border-top: 1px solid var(--line);
    }
    .rail-head h2 {
      font-family: "Syne", sans-serif;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--ink);
      margin: 0;
    }
    .rail-hint { font-size: 13px; color: var(--muted); margin: 0; }

    .rail {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
    }
    .tier {
      position: relative;
      text-align: left;
      font: inherit;
      color: inherit;
      cursor: pointer;
      background: var(--paper);
      border: 1.5px solid var(--line);
      border-radius: 18px;
      padding: 26px 24px 24px;
      transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
      box-shadow: 0 2px 14px rgba(26,26,26,0.03);
    }
    .tier:hover { transform: translateY(-4px); box-shadow: 0 14px 34px rgba(26,26,26,0.08); }
    .tier:focus-visible { outline: 3px solid var(--coral); outline-offset: 3px; }
    .tier.is-selected {
      border-color: var(--coral);
      box-shadow: 0 0 0 3px var(--coral-soft), 0 18px 40px rgba(255,107,74,0.18);
      transform: translateY(-4px);
    }
    .tier-badge {
      position: absolute;
      top: 18px; right: 18px;
      width: 24px;
      height: 24px;
      display: grid;
      place-items: center;
      font-size: 13px;
      font-weight: 700;
      line-height: 1;
      color: var(--paper);
      background: var(--coral);
      border-radius: 50%;
      opacity: 0;
      transform: scale(0.6);
      transition: opacity 0.16s ease, transform 0.16s ease;
    }
    .tier.is-selected .tier-badge { opacity: 1; transform: scale(1); }
    .tier-name {
      font-family: "Syne", sans-serif;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--coral-deep);
      font-weight: 700;
      margin: 0 0 10px;
      /* reserve room so the selected-tier check badge never overlaps the label */
      padding-right: 40px;
    }
    .tier-summary { font-size: 14.5px; color: #333; margin: 0 0 18px; min-height: 2.6em; }
    .tier-price {
      font-family: "Syne", sans-serif;
      font-size: 34px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: var(--ink);
      margin: 0;
    }
    .tier-timeline { font-size: 13px; color: var(--muted); margin: 4px 0 18px; }
    .tier-deliverables {
      list-style: none;
      padding: 0;
      margin: 0;
      border-top: 1px solid var(--line);
      padding-top: 16px;
    }
    .tier-deliverables li {
      font-size: 13.5px;
      color: #333;
      padding-left: 22px;
      position: relative;
      margin-bottom: 9px;
    }
    .tier-deliverables li::before {
      content: "";
      position: absolute;
      left: 4px; top: 9px;
      width: 6px; height: 6px;
      border-radius: 50%;
      background: var(--coral);
    }

    /* ── Footer disclaimer ──────────────────────────────────── */
    footer.disclaimer {
      margin: 56px 0 12px;
      padding-top: 24px;
      border-top: 1px solid var(--line);
      font-size: 13px;
      color: var(--muted);
      max-width: 64ch;
    }

    /* ── Sticky CTA bar ─────────────────────────────────────── */
    .cta {
      position: fixed;
      left: 0; right: 0; bottom: 0;
      z-index: 10;
      background: rgba(255,255,255,0.86);
      backdrop-filter: saturate(140%) blur(12px);
      -webkit-backdrop-filter: saturate(140%) blur(12px);
      border-top: 1px solid var(--line);
      box-shadow: 0 -8px 30px rgba(26,26,26,0.06);
    }
    .cta-inner {
      max-width: 880px;
      margin: 0 auto;
      padding: 16px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
      flex-wrap: wrap;
    }
    .cta-copy { display: flex; flex-direction: column; gap: 2px; }
    .cta-lead { font-family: "Syne", sans-serif; font-weight: 700; font-size: 16px; }
    .cta-tier { font-size: 13.5px; color: var(--muted); }
    .cta-tier strong { color: var(--ink); font-weight: 600; }
    .cta-button {
      display: inline-block;
      background: var(--coral);
      color: var(--paper);
      font-family: "Syne", sans-serif;
      font-weight: 700;
      font-size: 15px;
      text-decoration: none;
      padding: 14px 26px;
      border-radius: 999px;
      white-space: nowrap;
      transition: background 0.16s ease, transform 0.16s ease;
    }
    .cta-button:hover { background: var(--coral-deep); transform: translateY(-1px); }
    .cta-button:focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; }
    .cta-note { font-size: 13.5px; color: var(--muted); max-width: 34ch; }

    /* Tablet / large phone: the sticky CTA wraps its button under the copy, so
       give the page more bottom clearance. */
    @media (max-width: 760px) {
      body { padding-bottom: 168px; }
    }
    /* Phones: trim the generous desktop spacing, stack the CTA full-width, and
       leave room for the now-taller bar. */
    @media (max-width: 600px) {
      body { padding-bottom: 196px; }
      .wrap { padding: 0 20px; }
      .hero { padding: 36px 0 32px; }
      .rail-head { padding-top: 28px; }
      .tier { padding: 22px 20px 20px; }
      .cta-inner { justify-content: center; text-align: center; padding: 14px 20px; }
      .cta-copy { align-items: center; }
      .cta-button { width: 100%; text-align: center; }
      .cta-note { max-width: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      * { transition: none !important; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="wrap">
      <p class="brand">Propaganda<span>.</span></p>
      <div class="hero">
        <p class="eyebrow">${eyebrow}</p>
        <h1>Here's how we'd take this on.</h1>
        <p class="scope">${esc(quote.scope)}</p>
      </div>
    </div>
  </header>

  <main class="wrap">
    <div class="rail-head">
      <h2>Your options</h2>
      <p class="rail-hint">Pick the one that fits — we'll tailor it on the call.</p>
    </div>
    <div class="rail" role="radiogroup" aria-label="Pricing options">
${tiers.map((tier, i) => renderTierCard(tier, i, i === 0)).join("\n")}
    </div>

    <footer class="disclaimer">
      These options reflect our current understanding of the brief. A short intro
      call will let us clarify the scope and tailor the right option for you.
      Prepared by Propaganda.
    </footer>
  </main>

  <div class="cta" role="region" aria-label="Next step">
    <div class="cta-inner">
      <div class="cta-copy">
        <span class="cta-lead">Ready to start?</span>
        ${ctaPriceLine}
      </div>
      ${cta}
    </div>
  </div>

  <script>
    (function () {
      var ctaTier = document.getElementById("cta-tier");
      var tiers = Array.prototype.slice.call(document.querySelectorAll(".tier"));
      function select(el) {
        tiers.forEach(function (t) {
          var on = t === el;
          t.classList.toggle("is-selected", on);
          t.setAttribute("aria-checked", on ? "true" : "false");
        });
        if (ctaTier) {
          ctaTier.innerHTML =
            "Talk through the <strong>" + el.dataset.tierName +
            "</strong> option — <strong>" + el.dataset.tierPrice + "</strong>";
        }
      }
      tiers.forEach(function (t) {
        t.addEventListener("click", function () { select(t); });
        t.addEventListener("keydown", function (e) {
          // Arrow keys move selection across the radiogroup.
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" &&
              e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          var i = tiers.indexOf(t);
          var next = (e.key === "ArrowRight" || e.key === "ArrowDown")
            ? (i + 1) % tiers.length
            : (i - 1 + tiers.length) % tiers.length;
          tiers[next].focus();
          select(tiers[next]);
        });
      });
    })();
  </script>
</body>
</html>
`
}
