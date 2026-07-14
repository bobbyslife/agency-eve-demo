# Core database schema

This document describes the four tables created in Wave 0. Slice subagents own
their own tables and document them in `docs/schema/[slice].md`.

## Tables

### `clients`

A Propaganda Client (usually a company or organization). One Client can own
multiple `client_workspaces` in future versions; v1 assumes a single workspace
per Client.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key, default random. |
| `name` | `varchar(255)` | Display name derived from workspace metadata or admin input. |
| `domain` | `varchar(255)` | Optional company domain. |
| `verified` | `boolean` | True once a Propaganda Admin has verified the identity. |
| `needs_verification` | `boolean` | True for auto-derived identities pending admin review. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

### `client_workspaces`

A Slack workspace owned by a Client where the Agency bot is installed.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `client_id` | `uuid` | FK → `clients.id`. |
| `slack_workspace_id` | `varchar(255)` | Slack team ID, unique. |
| `slack_team_name` | `varchar(255)` | Human-readable team name. |
| `invited_channels` | `jsonb` | Array of channel IDs the bot has been invited to. |
| `created_at` | `timestamptz` | Auto-set. |
| `updated_at` | `timestamptz` | Auto-updated. |

**Indexes:**
- `client_workspaces_client_id_idx` on `client_id`.
- Unique index on `slack_workspace_id`.

### `requests`

A client Request tracked through its full lifecycle. One Slack thread maps to
one active Request.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `workspace_id` | `uuid` | FK → `client_workspaces.id`. |
| `channel_id` | `varchar(255)` | Slack channel ID. |
| `thread_id` | `varchar(255)` | Slack thread timestamp. |
| `status` | `request_status` | Enum (see below). Defaults to `Mentioned`. |
| `created_at` | `timestamptz` | Auto-set. |
| `updated_at` | `timestamptz` | Auto-updated. |

**Indexes:**
- Unique index `requests_thread_idx` on (`workspace_id`, `channel_id`, `thread_id`) enforces one Request per thread.
- `requests_status_idx` on `status`.

### `request_activity`

Generic audit log for domain actions. `target_type` + `target_id` allow the same
table to record activity against Requests, Client Memory, Quotes, etc.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `request_id` | `uuid` | Nullable FK → `requests.id`. Populated when `target_type` is `"request"`. |
| `actor` | `text` | Slack user ID or system actor. |
| `action` | `text` | Domain action, e.g. `request.created`, `request.transition`. |
| `target_type` | `text` | Entity type, e.g. `request`, `memory`, `quote`. |
| `target_id` | `text` | Entity ID. |
| `metadata` | `jsonb` | Arbitrary structured metadata. Defaults to `{}`. |
| `created_at` | `timestamptz` | Auto-set. |

**Indexes:**
- `request_activity_request_id_idx` on `request_id`.
- `request_activity_target_idx` on (`target_type`, `target_id`).

## Enums

### `request_status`

Canonical Request lifecycle statuses, defined in `src/shared/types.ts`:

1. `Mentioned`
2. `Researching`
3. `Clarifying`
4. `BriefConfirmed`
5. `DraftingQuote`
6. `InternalReview`
7. `NeedsClientInfo`
8. `ApprovedNextStep`
9. `SentToClient`
10. `Closed`

## pgvector

The `pgvector` extension is enabled by `scripts/ensure-pgvector.js` during
`npm run db:setup`. The core tables do not contain vector columns; slices that
need embeddings (memory, quote corpus) will add their own vector columns and
can rely on the extension already being present.
