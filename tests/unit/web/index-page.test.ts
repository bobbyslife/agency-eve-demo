import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// The marketing landing page ships as a static asset served at `/`. eve reserves
// `GET /` for its framework status page and drops any channel route on `/`, so
// the page lives in `public/index.html`. On Vercel a post-build rewrite
// (`scripts/patch-vercel-landing-route.mjs`) points `/` at this file ahead of
// eve's framework route. Keep this test pointed at that file.
const indexPageHtml = readFileSync(
  fileURLToPath(new URL("../../../public/index.html", import.meta.url)),
  "utf8",
)

describe("public/index.html", () => {
  it("is a complete HTML document cloned from the Agency landing page", () => {
    expect(indexPageHtml).toContain("<!doctype html>")
    expect(indexPageHtml).toContain("Agency — A vetted agency network inside Slack")
    expect(indexPageHtml).toContain("--paper:#fbf8ef")
    expect(indexPageHtml).toContain('class="hero"')
    expect(indexPageHtml).toContain('id="how"')
    expect(indexPageHtml).toContain('id="faq"')
  })

  it("loads Inter from Google Fonts", () => {
    expect(indexPageHtml).toContain("fonts.googleapis.com")
    expect(indexPageHtml).toContain("family=Inter")
  })
})
