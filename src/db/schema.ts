/**
 * Drizzle ORM schema for Agency — Wave 0 core tables only.
 *
 * This file intentionally contains only the four tables every slice depends on:
 * clients, client_workspaces, requests, and request_activity. Slice subagents
 * own their own tables (services, past_quotes, client_memory, research_notes,
 * etc.) and will add them in follow-up PRs.
 *
 * The pgvector extension is enabled by `npm run db:setup` / `scripts/ensure-pgvector.js`
 * so that slice tables can use vector columns without re-running CREATE EXTENSION.
 */

import { sql } from "drizzle-orm"
import {
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core"
import { REQUEST_STATUSES } from "../shared/types"

// ── Enums ───────────────────────────────────────────────────────────────────

export const requestStatusEnum = pgEnum("request_status", [...REQUEST_STATUSES])

export const researchConfidenceEnum = pgEnum("research_confidence", ["high", "medium", "low"])

export const corpusSuggestionStatusEnum = pgEnum("corpus_suggestion_status", [
  "pending",
  "approved",
  "rejected",
])

export const corpusSuggestionTypeEnum = pgEnum("corpus_suggestion_type", ["service", "past_quote"])

// ── Tables ──────────────────────────────────────────────────────────────────

/** A Propaganda Client (usually a company or organization). */
export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  domain: varchar("domain", { length: 255 }),
  /** Whether the Client identity has been verified by a Propaganda Admin. */
  verified: boolean("verified").default(false).notNull(),
  /**
   * Set to true when the Client is created from workspace metadata so an admin
   * can review and correct the identity before quoting.
   */
  needsVerification: boolean("needs_verification").default(true).notNull(),
  /**
   * Set to true once the Client has completed the company-context Onboarding
   * Scan in conversation with Agency. Distinct from admin verification.
   */
  onboardingCompleted: boolean("onboarding_completed").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

/**
 * A Slack workspace owned by a Client where the Agency bot is installed.
 *
 * One Client may own multiple Client Workspaces in future versions; v1 keeps a
 * single workspace per Client.
 */
export const clientWorkspaces = pgTable(
  "client_workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .references(() => clients.id)
      .notNull(),
    slackWorkspaceId: varchar("slack_workspace_id", { length: 255 }).notNull().unique(),
    slackTeamName: varchar("slack_team_name", { length: 255 }),
    invitedChannels: jsonb("invited_channels").default(sql`'[]'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("client_workspaces_client_id_idx").on(table.clientId)],
)

/**
 * A client Request tracked through its full lifecycle.
 *
 * One Slack thread maps to one active Request. A unique index on
 * (workspaceId, channelId, threadId) enforces this mapping at the database level.
 */
export const requests = pgTable(
  "requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .references(() => clientWorkspaces.id)
      .notNull(),
    channelId: varchar("channel_id", { length: 255 }).notNull(),
    threadId: varchar("thread_id", { length: 255 }).notNull(),
    status: requestStatusEnum("status").default("Mentioned").notNull(),
    /** Opaque resumption context for Eve workflows; managed by the lifecycle manager. */
    context: jsonb("context").default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("requests_thread_idx").on(table.workspaceId, table.channelId, table.threadId),
    index("requests_status_idx").on(table.status),
  ],
)

/**
 * Generic audit log for domain actions.
 *
 * `targetType` + `targetId` allow the same table to record activity against
 * Requests, Client Memory, Quotes, etc. When `targetType` is `"request"`,
 * `targetId` is also stored as the foreign key `requestId` for timeline queries.
 */
export const requestActivity = pgTable(
  "request_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id").references(() => requests.id),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: jsonb("metadata").default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("request_activity_request_id_idx").on(table.requestId),
    index("request_activity_target_idx").on(table.targetType, table.targetId),
  ],
)

/**
 * Persistent fact about a Client, with source attribution and an embedding
 * for relevance-bounded retrieval.
 *
 * Slice G owns this table. It is intentionally separate from the core tables
 * so that memory can evolve independently of requests and workspaces.
 */
export const clientMemory = pgTable(
  "client_memory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .references(() => clients.id)
      .notNull(),
    content: text("content").notNull(),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    embedding: vector("embedding", { dimensions: 1536 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("client_memory_client_id_idx").on(table.clientId),
    index("client_memory_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
)

/**
 * Sourced findings from a bounded Research Pass.
 *
 * Research Notes are linked to a Request but are kept separate from the Brief
 * so that external assumptions are not treated as client-confirmed facts.
 */
export const researchNotes = pgTable(
  "research_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .references(() => requests.id)
      .notNull(),
    topic: text("topic").notNull(),
    finding: text("finding").notNull(),
    url: text("url"),
    confidence: researchConfidenceEnum("confidence").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("research_notes_request_id_idx").on(table.requestId),
    index("research_notes_topic_idx").on(table.topic),
  ],
)

/**
 * A structured Brief produced during intake and confirmed by the client.
 *
 * A Request has at most one confirmed Brief. The lean intake fields are stored
 * as plain text; optional references and constraints are stored as JSON arrays.
 */
export const briefs = pgTable(
  "briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .references(() => requests.id)
      .notNull(),
    goal: text("goal"),
    serviceCategory: text("service_category"),
    deliverables: text("deliverables"),
    deadline: text("deadline"),
    budgetSignal: text("budget_signal"),
    references: jsonb("references").default(sql`'[]'::jsonb`).notNull(),
    constraints: jsonb("constraints").default(sql`'[]'::jsonb`).notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("briefs_request_id_idx").on(table.requestId),
    index("briefs_confirmed_at_idx").on(table.confirmedAt),
  ],
)

/**
 * A Service offering that informs Quote drafting.
 *
 * Admin-curated. Only active Services are retrieved by the Quote Agent.
 */
export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description").notNull(),
    typicalDeliverables: jsonb("typical_deliverables").default(sql`'[]'::jsonb`).notNull(),
    priceSignal: text("price_signal"),
    timelineSignal: text("timeline_signal"),
    active: boolean("active").default(true).notNull(),
    embedding: vector("embedding", { dimensions: 1536 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("services_active_idx").on(table.active),
    index("services_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
)

/**
 * A Vendor that can provide Quotes for a Brief through Agency.
 */
export const vendors = pgTable(
  "vendors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 255 }).notNull(),
    slackWorkspaceId: varchar("slack_workspace_id", { length: 255 }),
    reviewChannelId: varchar("review_channel_id", { length: 255 }),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("vendors_active_idx").on(table.active)],
)

/**
 * Maps a Service to the Vendors that can provide it.
 *
 * Used to match a Brief to the Vendors that should be invited to quote.
 */
export const vendorServices = pgTable(
  "vendor_services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .references(() => vendors.id)
      .notNull(),
    serviceId: uuid("service_id")
      .references(() => services.id)
      .notNull(),
    vendorNotes: text("vendor_notes"),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("vendor_services_vendor_id_idx").on(table.vendorId),
    index("vendor_services_service_id_idx").on(table.serviceId),
    uniqueIndex("vendor_services_vendor_service_idx").on(table.vendorId, table.serviceId),
  ],
)

/**
 * An approved historical Quote used to guide future pricing and scoping.
 *
 * Only Quotes that Propaganda has approved and explicitly imported become Past
 * Quotes. Rejected drafts stay attached to their Request for audit only.
 */
export const pastQuotes = pgTable(
  "past_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").references(() => clients.id),
    serviceId: uuid("service_id").references(() => services.id),
    scopeSummary: text("scope_summary").notNull(),
    finalPrice: text("final_price").notNull(),
    timeline: text("timeline").notNull(),
    tags: jsonb("tags").default(sql`'[]'::jsonb`).notNull(),
    embedding: vector("embedding", { dimensions: 1536 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("past_quotes_client_id_idx").on(table.clientId),
    index("past_quotes_service_id_idx").on(table.serviceId),
    index("past_quotes_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
)

/**
 * A Quote drafted by a Vendor for internal review.
 *
 * A single Request may have multiple Quotes from different Vendors.
 */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .references(() => requests.id)
      .notNull(),
    vendorId: uuid("vendor_id")
      .references(() => vendors.id)
      .notNull(),
    scope: text("scope").notNull(),
    timeline: text("timeline").notNull(),
    price: text("price").notNull(),
    /** Client-facing pricing tiers (highest → lowest), rendered in the Quote PDF. */
    tiers: jsonb("tiers").default(sql`'[]'::jsonb`).notNull(),
    assumptions: jsonb("assumptions").default(sql`'[]'::jsonb`).notNull(),
    uncertainty: jsonb("uncertainty").default(sql`'[]'::jsonb`).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /**
     * The Propaganda-approved message that is delivered to the client. Captured
     * during approval and read by the Client Messenger for delivery.
     */
    clientFacingMessage: text("client_facing_message"),
    /**
     * Optional internal note left by the Propaganda Admin on approval. Kept for
     * the record only — it is never shown to the client.
     */
    internalNote: text("internal_note"),
    /**
     * Public Vercel Blob URL for the generated Quote PDF, created when the
     * Quote is delivered to the client.
     */
    pdfUrl: text("pdf_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("quotes_request_id_idx").on(table.requestId),
    index("quotes_vendor_id_idx").on(table.vendorId),
  ],
)

/**
 * Maps a Propaganda Workspace review thread to a Request.
 *
 * When the Review Publisher posts a review message in the Propaganda Workspace,
 * this table stores the resulting thread coordinates so that admin actions can
 * be resolved back to the correct Request.
 */
export const reviewThreads = pgTable(
  "review_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .references(() => requests.id)
      .notNull(),
    channelId: varchar("channel_id", { length: 255 }).notNull(),
    threadId: varchar("thread_id", { length: 255 }).notNull(),
    messageId: varchar("message_id", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("review_threads_thread_idx").on(table.channelId, table.threadId),
    index("review_threads_request_id_idx").on(table.requestId),
  ],
)

/**
 * Agent-submitted suggestions for new Services or Past Quote candidates.
 *
 * Suggestions remain pending until a Propaganda Admin approves them. They are
 * never visible to the Quote Agent.
 */
export const corpusSuggestions = pgTable(
  "corpus_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: corpusSuggestionTypeEnum("type").notNull(),
    payload: jsonb("payload").default(sql`'[]'::jsonb`).notNull(),
    suggestedBy: text("suggested_by").notNull(),
    reason: text("reason"),
    status: corpusSuggestionStatusEnum("status").default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("corpus_suggestions_status_idx").on(table.status)],
)

/**
 * Propaganda Admin roster.
 *
 * Admins are identified by their Slack user ID. A single shared Slack user
 * group can also be configured as a fallback (see env), but the database is
 * the source of truth for individual admin membership.
 */
export const propagandaAdmins = pgTable(
  "propaganda_admins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Slack user ID of the admin. */
    userId: varchar("user_id", { length: 255 }).notNull().unique(),
    /** Human-readable name or note (optional). */
    label: varchar("label", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("propaganda_admins_user_id_idx").on(table.userId)],
)

/**
 * Per-Client-Workspace Slack install record written by the self-owned Slack
 * app's OAuth flow.
 *
 * Keyed by the Slack `team_id` so Agency can serve multiple Client Workspaces
 * at once, each with its own long-lived bot token. Rotation is off (see
 * ADR-0007): the token is written once per install and treated as long-lived;
 * re-installing the same workspace upserts (replaces) the row. `botUserId` is
 * captured at install time so inbound single-stream events can detect mentions
 * by matching `<@botUserId>` in message text.
 */
export const slackInstallations = pgTable("slack_installations", {
  /** Slack workspace/team id (`T…`); the natural key for an install. */
  teamId: varchar("team_id", { length: 255 }).primaryKey(),
  /** Long-lived bot token (`xoxb-…`) used for all outbound Web API calls. */
  botToken: text("bot_token").notNull(),
  /** Slack user id of the installed bot, used for mention detection. */
  botUserId: varchar("bot_user_id", { length: 255 }).notNull(),
  /** Granted OAuth scopes, as returned by `oauth.v2.access`. */
  scopes: jsonb("scopes").default(sql`'[]'::jsonb`).notNull(),
  installedAt: timestamp("installed_at", { withTimezone: true }).defaultNow().notNull(),
})

/**
 * Durable dedup ledger for inbound Slack events (ADR-0007 single-stream ingest).
 *
 * Slack's Events API retries deliveries, and Agency runs on serverless compute
 * where several cold-start instances can receive the same event concurrently.
 * The `event_id` Slack assigns each delivery is claimed here as a primary key,
 * so a unique-insert race resolves to exactly one winner: the first writer
 * processes the event and drives the Request, every retry or concurrent
 * duplicate loses the insert and is dropped without a second reply.
 */
export const processedSlackEvents = pgTable("processed_slack_events", {
  /** Slack `event_id` (`Ev…`); the natural key that makes processing idempotent. */
  eventId: varchar("event_id", { length: 255 }).primaryKey(),
  /** When this event was first claimed. */
  processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow().notNull(),
})

/**
 * Per-thread turn lease serialising Slack conversation turns.
 *
 * Event-id dedup (above) only suppresses redeliveries of the SAME event; two
 * DIFFERENT messages on one thread still race each other on serverless compute,
 * both reading the same intake state and both replying (the double-reply /
 * stale-recap incident). This table is a time-bounded lease keyed by the Slack
 * thread coordinates: a turn upserts the row with `locked_until = now() + TTL`
 * guarded by `locked_until < now()`, so exactly one turn per thread runs at a
 * time and later events wait their turn. The TTL bounds how long a crashed
 * holder (a function instance that died mid-turn) can block its thread.
 */
export const threadTurnLocks = pgTable(
  "thread_turn_locks",
  {
    /** Slack team id (`T…`) — raw Slack coordinates, available before Client resolution. */
    slackTeamId: varchar("slack_team_id", { length: 255 }).notNull(),
    channelId: varchar("channel_id", { length: 255 }).notNull(),
    threadId: varchar("thread_id", { length: 255 }).notNull(),
    /** Lease expiry; a row with `locked_until` in the past is free to claim. */
    lockedUntil: timestamp("locked_until", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      name: "thread_turn_locks_pk",
      columns: [table.slackTeamId, table.channelId, table.threadId],
    }),
  ],
)
