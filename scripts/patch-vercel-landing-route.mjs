// Post-build patch: serve the marketing landing page at `/` on Vercel.
//
// The landing page ships as a static asset (`public/index.html`), which eve's
// build copies into the Vercel Build Output at `.vercel/output/static/index.html`.
// eve also reserves `GET /` for its framework "running" status page and emits it
// as a serverless function route (`{ src: "/", dest: "/index" }` → `index.func`).
//
// On Vercel's Build Output API, `{ handle: "filesystem" }` serves static files by
// EXACT path only — it does NOT directory-index a bare `/` to `index.html`. So a
// request for `/` skips the static file and falls through to eve's function route,
// which renders the eve page instead of our landing page. (The local `eve start`
// Node server does directory-index `/`, which is why this only breaks on Vercel.)
//
// The fix: insert a rewrite `{ src: "/", dest: "/index.html" }` BEFORE the
// filesystem handler. Vercel rewrites `/` → `/index.html`, then the filesystem
// handler serves the static asset, and eve's `/` function route is never reached.
//
// This runs after `eve build` (see package.json). It is a no-op locally, where
// `eve build` writes `.output/` (Node server) instead of `.vercel/output/`.

import { readFile, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

const CONFIG_PATH = resolve(process.cwd(), ".vercel/output/config.json")
const ROOT_REWRITE = { src: "/", dest: "/index.html" }

async function main() {
  if (!existsSync(CONFIG_PATH)) {
    // Not a Vercel build (local `eve build` writes `.output/` instead). Nothing
    // to patch — the Node server already serves `index.html` at `/`.
    console.log("[patch-landing-route] no .vercel/output/config.json; skipping (local build)")
    return
  }

  const config = JSON.parse(await readFile(CONFIG_PATH, "utf8"))
  const routes = config.routes
  if (!Array.isArray(routes)) {
    throw new Error("[patch-landing-route] unexpected config.json shape: `routes` is not an array")
  }

  // Idempotent: if the rewrite is already present, leave the config untouched so
  // repeated builds don't accumulate duplicate routes.
  const alreadyPatched = routes.some(
    (route) => route?.src === ROOT_REWRITE.src && route?.dest === ROOT_REWRITE.dest,
  )
  if (alreadyPatched) {
    console.log("[patch-landing-route] `/` → /index.html rewrite already present; skipping")
    return
  }

  // Insert the rewrite just before the filesystem handler so the static asset is
  // served for `/`. Fall back to the front of the list if no filesystem phase
  // exists (shouldn't happen for a Vercel build, but keeps the patch safe).
  const filesystemIndex = routes.findIndex((route) => route?.handle === "filesystem")
  const insertAt = filesystemIndex === -1 ? 0 : filesystemIndex
  routes.splice(insertAt, 0, ROOT_REWRITE)

  await writeFile(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`)
  console.log(
    `[patch-landing-route] inserted \`/\` → /index.html rewrite at route index ${insertAt}`,
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
