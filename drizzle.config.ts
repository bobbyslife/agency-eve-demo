import { defineConfig } from "drizzle-kit"
import { env } from "./src/env"

/**
 * Drizzle Kit configuration for local Postgres with pgvector.
 *
 * Run `npm run db:setup` to enable the pgvector extension and push the schema.
 * Run `npm run db:generate` to create versioned migration SQL files.
 */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: env.DATABASE_URL,
  },
})
