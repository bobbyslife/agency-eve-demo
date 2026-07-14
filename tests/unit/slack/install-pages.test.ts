import { describe, expect, it } from "vitest"
import {
  buildInstallLandingPage,
  renderCallbackPage,
  renderInstallPage,
} from "../../../src/slack/install-pages"

describe("renderInstallPage", () => {
  it("renders a branded landing page with the install URL on the CTA", () => {
    const html = renderInstallPage("https://slack.com/oauth/v2/authorize?state=abc")

    expect(html).toContain("<!doctype html>")
    expect(html).toContain("Agency · Add to Slack")
    expect(html).toContain("Add Agency to Slack")
    expect(html).toContain('href="https://slack.com/oauth/v2/authorize?state=abc"')
    expect(html).toContain("Add to Slack")
    expect(html).toContain("PROPAGANDA")
  })

  it("escapes the install URL so malicious query params cannot inject markup", () => {
    const html = renderInstallPage('https://slack.com/oauth?state=abc" onclick="evil()')

    expect(html).not.toContain('onclick="evil()"')
    expect(html).toContain('href="https://slack.com/oauth?state=abc&quot; onclick=&quot;evil()"')
  })

  it("uses the shared Agency brand shell", () => {
    const html = renderInstallPage("https://slack.com/oauth")

    expect(html).toContain('class="wordmark"')
    expect(html).toContain("Agency")
    expect(html).toContain('class="card"')
    expect(html).toContain("--paper: #fbf8ef")
    expect(html).toContain("--green: #cce69d")
  })
})

describe("renderCallbackPage", () => {
  it("renders the success state by default", () => {
    const html = renderCallbackPage(true)

    expect(html).toContain("Agency · Installed")
    expect(html).toContain("You're all set")
    expect(html).toContain("Agency is now connected to your Slack workspace")
    expect(html).toContain('href="slack://open"')
    // The error markup is present but hidden via CSS in the success state.
    expect(html).not.toContain('<body class="error"')
  })

  it("renders the error state when success is false", () => {
    const html = renderCallbackPage(false)

    expect(html).toContain("Agency · Install failed")
    expect(html).toContain('class="error"')
    expect(html).toContain("Something went wrong")
    expect(html).toContain("We couldn't finish connecting Agency to your workspace")
  })

  it("hides success content and CTA in the error state", () => {
    const html = renderCallbackPage(false)

    expect(html).toContain("body.error .success-only { display: none; }")
    expect(html).toContain("body.error .cta { display: none; }")
  })

  it("shows error content only when the error class is applied", () => {
    const html = renderCallbackPage(false)

    expect(html).toContain(".error-only { display: none; }")
    expect(html).toContain("body.error .error-only { display: block; }")
  })

  it("shares the same brand shell as the install page", () => {
    const successHtml = renderCallbackPage(true)

    expect(successHtml).toContain('class="wordmark"')
    expect(successHtml).toContain("Agency")
    expect(successHtml).toContain('Built by <span class="by">PROPAGANDA</span>')
    expect(successHtml).toContain('class="card"')
  })
})

describe("buildInstallLandingPage", () => {
  it("renders the install landing page with a signed Slack authorize URL", () => {
    const html = buildInstallLandingPage("a-very-secret-signing-secret")

    expect(html).toContain("Agency · Add to Slack")
    expect(html).toContain("Add to Slack")
    // The rendered page links to Slack's authorize endpoint with a state param.
    expect(html).toContain('href="https://slack.com/oauth/v2/authorize')
    expect(html).toContain("state=")
  })

  it("produces different HTML on successive calls (different state nonces)", () => {
    const first = buildInstallLandingPage("secret")
    const second = buildInstallLandingPage("secret")

    expect(first).not.toBe(second)
  })
})
