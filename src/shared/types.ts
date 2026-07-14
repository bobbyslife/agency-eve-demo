/**
 * Shared domain types and interfaces for Agency.
 *
 * These contracts are owned by the Orchestrator. Slice subagents may consume
 * them but should not change them without coordinating through the Orchestrator.
 */

// ── Branded primitives for entity IDs ───────────────────────────────────────

declare const brand: unique symbol

type Brand<T, B extends string> = T & { readonly [brand]: B }

/** Unique identifier for a Slack workspace / Client Workspace record. */
export type WorkspaceId = Brand<string, "WorkspaceId">
export const WorkspaceId = (value: string): WorkspaceId => value as WorkspaceId

/** Unique identifier for a Propaganda Client. */
export type ClientId = Brand<string, "ClientId">
export const ClientId = (value: string): ClientId => value as ClientId

/** Unique identifier for a client Request. */
export type RequestId = Brand<string, "RequestId">
export const RequestId = (value: string): RequestId => value as RequestId

/** Unique identifier for a confirmed Brief. */
export type BriefId = Brand<string, "BriefId">
export const BriefId = (value: string): BriefId => value as BriefId

/** Unique identifier for an internal Quote. */
export type QuoteId = Brand<string, "QuoteId">
export const QuoteId = (value: string): QuoteId => value as QuoteId

/** Unique identifier for a Quote vendor. */
export type VendorId = Brand<string, "VendorId">
export const VendorId = (value: string): VendorId => value as VendorId

/** Unique identifier for a Vendor Service (a Service offered by a specific Vendor). */
export type VendorServiceId = Brand<string, "VendorServiceId">
export const VendorServiceId = (value: string): VendorServiceId => value as VendorServiceId

/** Unique identifier for a Service in the quote corpus. */
export type ServiceId = Brand<string, "ServiceId">
export const ServiceId = (value: string): ServiceId => value as ServiceId

/** Unique identifier for an approved Past Quote. */
export type PastQuoteId = Brand<string, "PastQuoteId">
export const PastQuoteId = (value: string): PastQuoteId => value as PastQuoteId

/** Unique identifier for a Client Memory entry. */
export type MemoryId = Brand<string, "MemoryId">
export const MemoryId = (value: string): MemoryId => value as MemoryId

/** Unique identifier for a Request Activity / audit log entry. */
export type ActivityId = Brand<string, "ActivityId">
export const ActivityId = (value: string): ActivityId => value as ActivityId

// ── Request lifecycle statuses ──────────────────────────────────────────────

/**
 * Canonical Request status values.
 *
 * The database stores these as strings. Use the union type for compile-time
 * safety and the array for runtime iteration / validation.
 */
export const REQUEST_STATUSES = [
  "Mentioned",
  "Researching",
  "Clarifying",
  "BriefConfirmed",
  "DraftingQuote",
  "InternalReview",
  "NeedsClientInfo",
  "ApprovedNextStep",
  "SentToClient",
  "Closed",
] as const

export type RequestStatus = (typeof REQUEST_STATUSES)[number]

// ── Slack domain event ──────────────────────────────────────────────────────

/**
 * Platform-agnostic event emitted by the Slack Event Router.
 *
 * Downstream modules receive only this shape so that Slack-specific payloads
 * are isolated at the boundary.
 */
export interface SlackDomainEvent {
  readonly kind: "slack.mention" | "slack.thread.reply" | "slack.direct_message"
  readonly workspaceId: WorkspaceId
  readonly channelId: string
  readonly channelType?: "channel" | "im"
  readonly threadId: string
  readonly messageId: string
  readonly userId: string
  readonly text: string
  /** ISO-8601 timestamp from the originating Slack message. */
  readonly timestamp: string
}

// ── Core domain entities ────────────────────────────────────────────────────

/** A Propaganda Client (usually a company or organization). */
export interface Client {
  readonly id: ClientId
  readonly name: string
  readonly domain?: string
  /** Whether the Client identity has been verified by a Propaganda Admin. */
  readonly verified: boolean
  /**
   * Whether the Client has completed the conversational Onboarding Scan.
   * Distinct from admin verification.
   */
  readonly onboardingCompleted: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A Slack workspace owned by a Client where the Agency bot is installed. */
export interface ClientWorkspace {
  readonly id: WorkspaceId
  readonly clientId: ClientId
  readonly slackWorkspaceId: string
  readonly slackTeamName?: string
  readonly invitedChannels: readonly string[]
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A client Request tracked through its full lifecycle. */
export interface Request {
  readonly id: RequestId
  readonly workspaceId: WorkspaceId
  readonly channelId: string
  readonly threadId: string
  readonly status: RequestStatus
  /**
   * Opaque resumption context for Eve workflows.
   *
   * Stored as JSONB in the database. Slices may read/write small, serialisable
   * values here to help a workflow resume after a crash or delay. The lifecycle
   * manager does not interpret the contents. Defaults to an empty object.
   */
  readonly context: Readonly<Record<string, unknown>>
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A structured Brief produced during intake and confirmed by the client. */
export interface Brief {
  readonly id: BriefId
  readonly requestId: RequestId
  readonly goal?: string
  readonly serviceCategory?: string
  readonly deliverables?: string
  readonly deadline?: string
  readonly budgetSignal?: string
  /** Optional links or documents the client referenced during intake. */
  readonly references?: readonly string[]
  /** Optional constraints (budget ceiling, timeline, tech stack, etc.). */
  readonly constraints?: readonly string[]
  readonly confirmedAt?: Date
  readonly createdAt: Date
  readonly updatedAt: Date
}

/**
 * One client-facing pricing option on a Quote.
 *
 * A Quote carries three tiers — the highest "everything" option down to a lean
 * essential one — so the client can choose. Tiers are what the client sees on
 * the quote page; they deliberately carry only the work and the price, never the
 * internal `assumptions` / `uncertainty` (those stay on the Quote for admins).
 */
export interface QuoteTier {
  /** Tier label, e.g. "Comprehensive", "Standard", "Essential". */
  readonly name: string
  /** One-line description of what this tier delivers. */
  readonly summary: string
  /** The concrete work included at this tier. */
  readonly deliverables: readonly string[]
  /** Price or range for this tier, e.g. "$3,500". */
  readonly price: string
  /** Estimated timeline for this tier, e.g. "2 weeks". */
  readonly timeline: string
}

/**
 * A Quote drafted by a Vendor for internal review.
 *
 * Quotes are never shown to the client until a Propaganda Admin approves the
 * client-facing next-step message. A single Request may have multiple Quotes
 * from different Vendors.
 */
export interface Quote {
  readonly id: QuoteId
  readonly requestId: RequestId
  readonly vendorId: VendorId
  readonly scope: string
  readonly timeline: string
  readonly price: string
  /**
   * Client-facing pricing options (highest/everything → lowest), shown on the
   * client-facing quote page. Empty until tiers are derived during drafting.
   */
  readonly tiers: readonly QuoteTier[]
  readonly assumptions: readonly string[]
  readonly uncertainty?: readonly string[]
  /**
   * Optional internal note left by the Propaganda Admin.
   * Kept for the internal record only — it is NEVER shown to the client.
   */
  readonly internalNote?: string
  /** Public Vercel Blob URL for the generated Quote PDF. */
  readonly pdfUrl?: string
  readonly approvedAt?: Date
  readonly sentAt?: Date
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A Vendor that can provide Quotes for a Brief through Agency. */
export interface Vendor {
  readonly id: VendorId
  readonly name: string
  readonly slackWorkspaceId?: string
  readonly reviewChannelId?: string
  readonly active: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A Service offering that informs Quote drafting. */
export interface Service {
  readonly id: ServiceId
  readonly name: string
  readonly description: string
  readonly typicalDeliverables: readonly string[]
  readonly priceSignal?: string
  readonly timelineSignal?: string
  readonly active: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A Service offered by a specific Vendor, used for vendor matching. */
export interface VendorService {
  readonly id: VendorServiceId
  readonly vendorId: VendorId
  readonly serviceId: ServiceId
  readonly vendorNotes?: string
  readonly active: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** An approved historical Quote used to guide future pricing and scoping. */
export interface PastQuote {
  readonly id: PastQuoteId
  readonly clientId?: ClientId
  readonly serviceId?: ServiceId
  readonly scopeSummary: string
  readonly finalPrice: string
  readonly timeline: string
  readonly tags: readonly string[]
  readonly embedding?: readonly number[]
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A persistent fact about a Client, with source attribution. */
export interface ClientMemory {
  readonly id: MemoryId
  readonly clientId: ClientId
  readonly content: string
  readonly source: string
  readonly sourceUrl?: string
  readonly embedding?: readonly number[]
  readonly createdAt: Date
  readonly updatedAt: Date
}

// ── Derived shapes ──────────────────────────────────────────────────────────

/**
 * A lightweight snippet returned by Client Memory retrieval.
 *
 * Only the most relevant snippets for the current thread should be surfaced
 * to the Intake Agent.
 */
export interface MemorySnippet {
  readonly memoryId: MemoryId
  readonly content: string
  readonly source: string
  readonly relevanceScore: number
}

/**
 * A single audit log entry.
 *
 * Stored as RequestActivity in the database. `targetType` + `targetId` let the
 * same table record actions against Requests, Memory entries, Quotes, etc.
 */
export interface AuditLogEntry {
  readonly id: ActivityId
  /** The Request this activity is associated with, when applicable. */
  readonly requestId?: RequestId
  readonly actor: string
  readonly action: string
  readonly targetType: string
  readonly targetId: string
  readonly metadata?: Readonly<Record<string, unknown>>
  readonly createdAt: Date
}

/**
 * Alias for `AuditLogEntry` matching the domain language in the PRD.
 *
 * The database table is `request_activity`; this type is the in-memory
 * representation used by the Audit Logger and Lifecycle Manager.
 */
export type RequestActivity = AuditLogEntry

/**
 * A sourced finding from a bounded Research Pass.
 *
 * Research Notes are linked to a Request but are kept separate from the Brief
 * so that external assumptions are not treated as client-confirmed facts.
 */
export interface ResearchNote {
  readonly id: string
  readonly requestId: RequestId
  readonly topic: string
  readonly finding: string
  readonly url?: string
  readonly confidence: "high" | "medium" | "low"
  readonly createdAt: Date
}

// ── Exhaustive variant guard ────────────────────────────────────────────────

/** Throws when a discriminated union variant is not handled. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(value)}`)
}
