/**
 * Database migration runner.
 *
 * Applies pending Drizzle migration SQL files from `src/db/migrations` against
 * the Postgres database configured by `DATABASE_URL`. This script is the
 * programmatic entry point used by `npm run db:migrate`.
 *
 * Why not Drizzle's built-in migrator? Drizzle decides what to apply by
 * comparing each journal entry's `when` timestamp against the single newest
 * `created_at` already in `__drizzle_migrations`: it runs an entry only when
 * `when > max(created_at)`. If a later migration is authored with a `when`
 * BELOW an already-applied one (hand-edited journal timestamps, clock skew,
 * cherry-picks), it is silently skipped FOREVER and never reported. That bug
 * has bitten this repo more than once (pdf_url, then tiers).
 *
 * This runner instead keys off the migration HASH: it applies any journal
 * entry whose hash is not yet recorded, in journal order, regardless of the
 * `when` value. That is order-independent and idempotent, so a migration can
 * never be skipped because of a non-monotonic timestamp. It stays wire-
 * compatible with Drizzle's table (`drizzle.__drizzle_migrations`, columns
 * `hash`/`created_at`) and Drizzle's hashing (`sha256` of the file contents),
 * so rows written by either runner are interchangeable.
 */

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import postgres from "postgres"

/**
 * Resolve the database URL without pulling in the full validated app env.
 *
 * A migration runner only needs `DATABASE_URL`; importing `../env` would force
 * every unrelated runtime variable (Slack channel ids, tokens, …) to be present
 * just to add a column. Read it from the process env, falling back to the local
 * dotenv files so `npm run db:migrate` works the same way the app does.
 */
function resolveDatabaseUrl(): string {
  if (process.env["DATABASE_URL"]) {
    return process.env["DATABASE_URL"]
  }
  for (const file of [".env", ".env.local"]) {
    const filePath = path.resolve(process.cwd(), file)
    if (!fs.existsSync(filePath)) {
      continue
    }
    const match = fs.readFileSync(filePath, "utf8").match(/^\s*DATABASE_URL\s*=\s*(.+?)\s*$/m)
    if (match?.[1]) {
      return match[1].replace(/^["']|["']$/g, "")
    }
  }
  throw new Error("DATABASE_URL is not set (checked process env, .env, .env.local)")
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "src", "db", "migrations")
const MIGRATIONS_SCHEMA = "drizzle"
const MIGRATIONS_TABLE = "__drizzle_migrations"

interface JournalEntry {
  readonly idx: number
  readonly when: number
  readonly tag: string
  readonly breakpoints: boolean
}

interface PreparedMigration {
  readonly tag: string
  readonly when: number
  readonly hash: string
  /** Individual statements, split on Drizzle's statement-breakpoint marker. */
  readonly statements: readonly string[]
}

/**
 * Read and hash every migration in the journal, exactly the way Drizzle does
 * (`sha256` of the raw file, statements split on `--> statement-breakpoint`),
 * so our `hash` values match any rows Drizzle's own migrator already wrote.
 */
function readMigrations(): PreparedMigration[] {
  const journalPath = path.join(MIGRATIONS_FOLDER, "meta", "_journal.json")
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries: JournalEntry[] }

  // Guard against the footgun described above: the journal SHOULD be strictly
  // increasing by `when`. We no longer depend on it, but Drizzle's own tooling
  // (and drizzle-kit) still does, so surface it loudly rather than let the next
  // person rediscover a silently-skipped migration.
  const entries = [...journal.entries].sort((a, b) => a.idx - b.idx)
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1]
    const curr = entries[i]
    if (prev && curr && curr.when <= prev.when) {
      console.warn(
        `⚠️  Journal timestamps are not strictly increasing: "${curr.tag}" (when=${curr.when}) ` +
          `is not after "${prev.tag}" (when=${prev.when}). This runner applies by hash and is ` +
          "unaffected, but Drizzle's built-in migrator and drizzle-kit would skip it. " +
          "Bump the later migration's `when` in meta/_journal.json to keep them compatible.",
      )
    }
  }

  return entries.map((entry) => {
    const sqlPath = path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`)
    const query = fs.readFileSync(sqlPath, "utf8")
    const statements = query
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    return {
      tag: entry.tag,
      when: entry.when,
      hash: crypto.createHash("sha256").update(query).digest("hex"),
      statements,
    }
  })
}

async function main(): Promise<void> {
  const client = postgres(resolveDatabaseUrl(), { max: 1 })

  try {
    const migrations = readMigrations()

    // Match Drizzle's bookkeeping table so rows stay interchangeable.
    await client.unsafe(`CREATE SCHEMA IF NOT EXISTS "${MIGRATIONS_SCHEMA}"`)
    await client.unsafe(
      `CREATE TABLE IF NOT EXISTS "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )`,
    )

    const appliedRows = await client.unsafe<{ hash: string }[]>(
      `SELECT hash FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
    )
    const applied = new Set(appliedRows.map((r) => r.hash))

    const pending = migrations.filter((m) => !applied.has(m.hash))
    if (pending.length === 0) {
      console.log(`All ${migrations.length} migrations already applied. Nothing to do.`)
    } else {
      console.log(`Applying ${pending.length} pending migration(s)...`)
      for (const migration of pending) {
        console.log(`  → ${migration.tag}`)
        // Each migration's statements plus its bookkeeping insert run in one
        // transaction, so a failure never records a half-applied migration.
        await client.begin(async (tx) => {
          for (const statement of migration.statements) {
            await tx.unsafe(statement)
          }
          await tx.unsafe(
            `INSERT INTO "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (hash, created_at) VALUES ($1, $2)`,
            [migration.hash, migration.when],
          )
        })
      }
      console.log("Migrations applied successfully.")
    }

    // Verify nothing was skipped: every journal migration must now be recorded.
    const verifyRows = await client.unsafe<{ hash: string }[]>(
      `SELECT hash FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
    )
    const recorded = new Set(verifyRows.map((r) => r.hash))
    const missing = migrations.filter((m) => !recorded.has(m.hash))
    if (missing.length > 0) {
      throw new Error(
        `Verification failed — these migrations are still not applied: ${missing
          .map((m) => m.tag)
          .join(", ")}`,
      )
    }
    console.log(`Verified: all ${migrations.length} journal migrations are applied.`)
  } finally {
    await client.end()
  }
}

main().catch((error: unknown) => {
  console.error("Migration failed:", error)
  process.exit(1)
})
