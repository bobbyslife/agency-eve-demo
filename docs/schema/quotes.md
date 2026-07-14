# Quotes schema

This document describes the tables added by Slice D — Quote from Services and Past Quotes.

## Tables

### `services`

A Service offering that informs Quote drafting. Admin-curated. Only active Services are retrieved by the Quote Agent.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `name` | `varchar(255)` | Short service name, e.g. "Brand Strategy Sprint". |
| `description` | `text` | Detailed description of what the service covers. |
| `typical_deliverables` | `jsonb` | Array of typical deliverables. Defaults to `[]`. |
| `price_signal` | `text` | Optional price range or signal. |
| `timeline_signal` | `text` | Optional timeline signal. |
| `active` | `boolean` | Whether the service can be retrieved. Defaults to `true`. |
| `embedding` | `vector(1536)` | Embedding of name + description for similarity search. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**

- `services_active_idx` on `active`.
- `services_embedding_idx` using `hnsw` on `embedding` with `vector_cosine_ops`.

### `past_quotes`

An approved historical Quote used to guide future pricing and scoping. Only Quotes that Propaganda has approved and explicitly imported become Past Quotes.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `client_id` | `uuid` | Optional FK → `clients.id`. |
| `service_id` | `uuid` | Optional FK → `services.id`. |
| `scope_summary` | `text` | Human summary of the approved scope. |
| `final_price` | `text` | Approved price string. |
| `timeline` | `text` | Approved timeline string. |
| `tags` | `jsonb` | Array of tags. Defaults to `[]`. |
| `embedding` | `vector(1536)` | Embedding of scope + price + timeline for similarity search. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**

- `past_quotes_client_id_idx` on `client_id`.
- `past_quotes_service_id_idx` on `service_id`.
- `past_quotes_embedding_idx` using `hnsw` on `embedding` with `vector_cosine_ops`.

### `quotes`

An internal Quote drafted for Propaganda review. Quotes are never shown to the client until a Propaganda Admin approves the client-facing next-step message.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `request_id` | `uuid` | FK → `requests.id`. |
| `scope` | `text` | Drafted scope statement. |
| `timeline` | `text` | Drafted timeline statement. |
| `price` | `text` | Drafted price statement. |
| `assumptions` | `jsonb` | Array of assumptions used in the draft. Defaults to `[]`. |
| `uncertainty` | `jsonb` | Array of unresolved uncertainties. Defaults to `[]`. |
| `approved_at` | `timestamptz` | Set when a Propaganda Admin approves the Quote. |
| `sent_at` | `timestamptz` | Set when the approved Quote is sent to the client. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**

- `quotes_request_id_idx` on `request_id`.

### `corpus_suggestions`

Agent-submitted suggestions for new Services or Past Quote candidates. Suggestions remain pending until a Propaganda Admin approves them. They are never visible to the Quote Agent.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `type` | `corpus_suggestion_type` | `"service"` or `"past_quote"`. |
| `payload` | `jsonb` | Raw suggestion payload. Defaults to `{}`. |
| `suggested_by` | `text` | Actor or system that submitted the suggestion. |
| `reason` | `text` | Optional reason for the suggestion. |
| `status` | `corpus_suggestion_status` | `"pending"`, `"approved"`, or `"rejected"`. Defaults to `"pending"`. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**

- `corpus_suggestions_status_idx` on `status`.

## Enums

- `corpus_suggestion_type`: `"service"`, `"past_quote"`.
- `corpus_suggestion_status`: `"pending"`, `"approved"`, `"rejected"`.

## Related modules

- `src/corpus/manager.ts` — Service/Past Quote CRUD, suggestion queue, and seeding.
- `agent/channels/admin-corpus.ts` — Protected admin channel routes for corpus management.
- `src/quote/retrieve.ts` — Embedding-based retrieval of Services and Past Quotes for a Brief.
- `src/quote/draft.ts` — LLM-based Quote drafting from a Brief and retrieved corpus.
- `src/quote/store.ts` — Quote persistence.
- `src/quote/trigger.ts` — Lifecycle trigger from `BriefConfirmed` to `InternalReview`.
- `src/agents/quote-agent/tools.ts` — Agent-facing tools for the Quote Agent.
- `src/shared/types.ts` — shared `Service`, `PastQuote`, `Quote`, and `CorpusSuggestion` types.
