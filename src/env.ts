import { createEnv } from "@t3-oss/env-core"
import { z } from "zod"

/**
 * Validated environment variables.
 *
 * All application code reads configuration through this module instead of
 * accessing `process.env` directly. Validation runs at import time so missing
 * or invalid required values fail loudly on startup rather than later at runtime.
 */
export const env = createEnv({
  server: {
    // ── Database ─────────────────────────────────────────────────────────────
    DATABASE_URL: z.string().url(),

    // ── Slack — client-facing bot ────────────────────────────────────────────
    // Runtime Slack auth is handled by the self-hosted Slack app channel
    // (`agent/channels/slack-self-hosted.ts`), which resolves per-workspace bot
    // tokens from the OAuth install store. These vars configure the install flow
    // and local Hono transport (`src/slack/*`).
    SLACK_BOT_TOKEN: z.string().min(1).optional(),
    SLACK_CLIENT_ID: z.string().min(1).optional(),
    SLACK_CLIENT_SECRET: z.string().min(1).optional(),
    SLACK_REDIRECT_URI: z.string().url().optional(),

    // ── Slack — Propaganda Workspace ─────────────────────────────────────────
    // PROPAGANDA_REVIEW_CHANNEL_ID is read live for the intake persona mode and
    // names the channel the Brief → Quote handoff posts admin reviews into.
    // PROPAGANDA_WORKSPACE_ID identifies that workspace: it gates the internal
    // persona and resolves the review channel's bot token from the OAuth install
    // store (Agency must be installed in the Propaganda Workspace).
    PROPAGANDA_WORKSPACE_ID: z.string().min(1).optional(),
    PROPAGANDA_REVIEW_CHANNEL_ID: z.string().min(1),

    // ── Authorization ────────────────────────────────────────────────────────
    PROPAGANDA_ADMIN_USER_IDS: z.string().optional(),
    PROPAGANDA_ADMIN_USER_GROUP_ID: z.string().optional(),

    // ── Client next-step booking ─────────────────────────────────────────────
    // Scheduling link the client is sent alongside their approved quote so they
    // can book a call with Bobby. Optional: when unset, the client message asks
    // them to reply in-thread to set up a time instead of linking out.
    BOBBY_BOOKING_URL: z.string().url().optional(),

    // ── Quote page (public, client-facing) ───────────────────────────────────
    // Base origin used to build the shareable public Quote page link
    // (`<base>/q/<quoteId>`, served by agent/channels/web.ts). Optional: when
    // unset, the link falls back to the Vercel deployment host (see
    // src/quote/page/url.ts), which is correct on a normal Vercel deploy.
    QUOTE_PUBLIC_BASE_URL: z.string().url().optional(),

    // ── Models ───────────────────────────────────────────────────────────────
    QUOTE_MODEL: z.string().optional(),
    INTAKE_MODEL: z.string().optional(),
    RESEARCH_MODEL: z.string().optional(),

    // ── Intake persona mode (dev override) ───────────────────────────────────
    AGENCY_INTAKE_MODE: z.enum(["client", "internal"]).optional(),

    // ── Eve runtime ───────────────────────────────────────────────────────────
    // When unset, createEveClient() falls back to Vercel deployment URLs in
    // production and localhost:3000 for local dev.
    EVE_HOST: z.string().url().optional(),
    EVE_API_TOKEN: z.string().optional(),

    // ── Vercel runtime ─────────────────────────────────────────────────────────
    // Populated automatically on Vercel deployments; used to self-address the
    // Eve agent backend without hardcoding a public URL.
    VERCEL_URL: z.string().optional(),
    VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),

    // ── Embeddings (optional) ────────────────────────────────────────────────
    // "stub" (default) uses a deterministic, non-semantic vector so tests and
    // local dev run without an embedding provider. "gateway" generates real
    // embeddings via the Vercel AI Gateway (EMBEDDING_MODEL, default
    // openai/text-embedding-3-small — 1536 dims, matching the pgvector schema).
    // Gateway auth is Vercel OIDC in prod or AI_GATEWAY_API_KEY locally.
    EMBEDDING_SOURCE: z.enum(["stub", "gateway"]).optional(),
    EMBEDDING_MODEL: z.string().optional(),
    AI_GATEWAY_API_KEY: z.string().min(1).optional(),

    // ── Research source (optional) ───────────────────────────────────────────
    // "stub" (default) returns no findings; "web" runs Claude's web search
    // server tool inline (reuses ANTHROPIC_API_KEY); "agent" runs the research
    // subagent's bounded agentic loop in the eve sandbox and returns findings.
    RESEARCH_SOURCE: z.enum(["stub", "web", "agent"]).optional(),

    // ── Vercel Blob ───────────────────────────────────────────────────────────
    BLOB_READ_WRITE_TOKEN: z.string().min(1).optional(),

    // ── Apify (Quote PDF rendering) ──────────────────────────────────────────
    // The Quote PDF is rendered by the Apify `url-to-pdf-converter` actor (see
    // src/quote/pdf/render.ts). APIFY_TOKEN authenticates the run and the PDF
    // download; APIFY_QUOTE_PDF_ACTOR_ID overrides the default actor id.
    APIFY_TOKEN: z.string().min(1).optional(),
    APIFY_QUOTE_PDF_ACTOR_ID: z.string().min(1).optional(),

    // ── Langfuse observability (optional) ────────────────────────────────────
    // LLM tracing + user-feedback scores (src/observability/langfuse.ts). All
    // Langfuse features no-op when the keys are unset, so local dev and tests
    // run without a Langfuse project. LANGFUSE_BASE_URL defaults to the SDK's
    // https://cloud.langfuse.com when unset (use the EU/US region URL or a
    // self-hosted origin otherwise).
    LANGFUSE_PUBLIC_KEY: z.string().min(1).optional(),
    LANGFUSE_SECRET_KEY: z.string().min(1).optional(),
    LANGFUSE_BASE_URL: z.string().url().optional(),

    // ── Optional secrets referenced in .env.example but not yet used in code ───
    SLACK_SIGNING_SECRET: z.string().optional(),
    PROPAGANDA_SLACK_SIGNING_SECRET: z.string().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})
