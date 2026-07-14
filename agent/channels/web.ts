/**
 * Public web channel.
 *
 * Serves the client-facing Quote page — the public replacement for the Quote
 * PDF. Unauthenticated routes:
 *
 *   - `GET /q/:quoteId` serves a Quote's bespoke, LLM-authored proposal page —
 *     its HTML is hosted on Vercel Blob and proxied inline here (not redirected,
 *     since Blob serves HTML as a download); an un-warmed page falls back to the
 *     deterministic template while it generates in the background (see
 *     `src/quote/page/serve.ts`).
 *   - `GET /q/:quoteId/og.png` renders the dynamic OG (social preview) image the
 *     page's `og:image` tag points at, so the link unfurls into a branded card.
 *
 * For the MVP the pages are public: the Quote's unguessable UUID in the path is
 * the only capability, so there is no per-viewer auth here. The admin review
 * thread, the `/quote` picker, and the client delivery message all link to the
 * page route.
 *
 * Routes mount at the app root (the Slack channel's routes are literally
 * `/slack/...`), so `/q/:quoteId` is served as-is.
 *
 * The root `/` marketing landing page is NOT served here. eve reserves `GET /`
 * for its framework "running" status page and registers it ahead of channel
 * routes, so a channel route on `/` is silently dropped from the built router.
 * Instead the landing page ships as a static asset at `public/index.html`,
 * which eve's build copies into the Vercel output at `static/index.html`.
 *
 * On Vercel, `{ handle: "filesystem" }` serves static files by exact path only —
 * it does NOT directory-index a bare `/` to `index.html` — so `/` would fall
 * through to eve's framework route. A post-build step (`scripts/patch-vercel-
 * landing-route.mjs`, wired into `pnpm build`) inserts a `/` → `/index.html`
 * rewrite ahead of the filesystem handler so the static page is served at `/`.
 * (The local `eve start` Node server directory-indexes `/` on its own, so the
 * rewrite is Vercel-only.) Edit `public/index.html` to change the landing page.
 */

import { defineChannel, GET } from "eve/channels"
import { findClientNameByRequestId } from "../../src/clients/lookup.js"
import { renderQuoteOgImage } from "../../src/quote/page/og.js"
import { serveQuotePage, warmQuotePage } from "../../src/quote/page/serve.js"
import { getQuoteById } from "../../src/quote/store.js"
import { NotFoundError } from "../../src/shared/errors.js"
import { QuoteId } from "../../src/shared/types.js"

export default defineChannel({
  routes: [
    GET("/q/:quoteId", async (_req, args) => {
      const quoteId = args.params["quoteId"]
      if (!quoteId) {
        return new Response("Missing quote id", { status: 400 })
      }

      try {
        const result = await serveQuotePage(QuoteId(quoteId))
        // Cold miss: serveQuotePage returned the template without blocking on the
        // LLM — generate and host the bespoke page in the background so the next
        // view serves it. Never await this in the request.
        if (result.warm) {
          args.waitUntil(warmQuotePage(result.warm))
        }
        // Serve the HTML inline (we proxy the hosted page rather than redirect to
        // the Blob URL, which would force a download).
        return new Response(result.html, {
          status: result.status,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          },
        })
      } catch (error) {
        console.error("Quote page: failed to resolve", { quoteId, error })
        return new Response("Something went wrong loading this quote.", {
          status: 500,
          headers: { "content-type": "text/plain; charset=utf-8" },
        })
      }
    }),

    GET("/q/:quoteId/og.png", async (_req, args) => {
      const quoteId = args.params["quoteId"]
      if (!quoteId) {
        return new Response("Missing quote id", { status: 400 })
      }

      try {
        const quote = await getQuoteById(QuoteId(quoteId))
        const clientName = await findClientNameByRequestId(quote.requestId)
        // ImageResponse is a Response subclass with the PNG body + headers.
        return renderQuoteOgImage(quote, clientName)
      } catch (error) {
        if (error instanceof NotFoundError) {
          return new Response("Quote not found", { status: 404 })
        }
        console.error("Quote OG image: failed to render", { quoteId, error })
        return new Response("Something went wrong rendering the preview image.", {
          status: 500,
          headers: { "content-type": "text/plain; charset=utf-8" },
        })
      }
    }),
  ],
})
