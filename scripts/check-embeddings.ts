/**
 * Read-only embedding audit.
 *
 * For each vector-backed table, reports how many rows exist, how many have an
 * embedding, and — for a small sample — how many of the 1536 dimensions are
 * non-zero. A dense vector (nearly all dims non-zero) is a real embedding; a
 * sparse one (only a handful non-zero) is the deterministic stub, which means
 * the row still needs `npm run db:reembed`.
 *
 * Usage: DATABASE_URL=<url> npx tsx scripts/check-embeddings.ts
 * Does not write anything.
 */
import postgres from "postgres"

const databaseUrl = process.env["DATABASE_URL"]
if (!databaseUrl) {
  console.error("DATABASE_URL is required")
  process.exit(1)
}

const sql = postgres(databaseUrl)

const TABLES = ["client_memory", "services", "past_quotes"] as const

function nonZeroCount(raw: unknown): number | null {
  if (typeof raw !== "string") return null
  // pgvector renders as "[0.1,0,-0.2,...]"
  const values = raw.replace(/^\[|\]$/g, "").split(",")
  return values.filter((v) => Number.parseFloat(v) !== 0).length
}

async function main(): Promise<void> {
  for (const table of TABLES) {
    const totalRows = await sql<{ total: number }[]>`
      SELECT count(*)::int AS total FROM ${sql(table)}
    `
    const total = totalRows[0]?.total ?? 0

    const embRows = await sql<{ withEmb: number }[]>`
      SELECT count(*)::int AS "withEmb" FROM ${sql(table)} WHERE embedding IS NOT NULL
    `
    const withEmb = embRows[0]?.withEmb ?? 0

    const sample = await sql<{ emb: string }[]>`
      SELECT embedding::text AS emb FROM ${sql(table)} WHERE embedding IS NOT NULL LIMIT 5
    `
    const densities = sample
      .map((r) => nonZeroCount(r.emb))
      .filter((n): n is number => n !== null)
    const verdict =
      densities.length === 0
        ? "no embeddings to sample"
        : densities.every((d) => d > 500)
          ? "REAL (dense)"
          : densities.some((d) => d > 500)
            ? "MIXED (some real, some stub — reembed pending)"
            : "STUB (sparse — run db:reembed)"

    console.log(
      `${table}: ${withEmb}/${total} rows embedded | sample non-zero dims: [${densities.join(", ")}] → ${verdict}`,
    )
  }

  await sql.end()
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("check-embeddings failed:", error)
    process.exit(1)
  })
