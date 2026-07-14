/**
 * Ensures the pgvector extension is enabled before Drizzle pushes the schema.
 *
 * Usage: npx tsx scripts/ensure-pgvector.ts
 * Requires DATABASE_URL to be set in the environment.
 */
import postgres from "postgres"
import { env } from "../src/env"

const sql = postgres(env.DATABASE_URL)
await sql`CREATE EXTENSION IF NOT EXISTS vector`
await sql.end()
console.log("pgvector extension is ready")
