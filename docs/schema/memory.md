# Client Memory schema

This document describes the `client_memory` table added by Slice G. It persists
Client Memory snippets with embeddings for relevance-bounded retrieval.

## Tables

### `client_memory`

A persistent fact about a Client, with source attribution and an embedding for
similarity search.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `client_id` | `uuid` | FK → `clients.id`. Every entry belongs to exactly one Client. |
| `content` | `text` | The memory snippet text. |
| `source` | `text` | Attribution, e.g. `slack.workspace.metadata`, `web.search`, `conversation.confirmed`, `admin.confirmed`. |
| `source_url` | `text` | Optional URL for web research or reference links. |
| `embedding` | `vector(1536)` | Embedding for similarity search. Nullable to allow content-only rows if generation fails. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**
- `client_memory_client_id_idx` on `client_id` for scoped listing.
- `client_memory_embedding_idx` using `hnsw` with `vector_cosine_ops` for fast similarity search.

## pgvector

The table relies on the `pgvector` extension, which is enabled by
`scripts/ensure-pgvector.js` during `npm run db:setup`.

## Related modules

- `src/memory/store.ts` — CRUD and vector retrieval.
- `src/memory/embeddings.ts` — embedding generation (configurable API or deterministic stub).
- `src/memory/onboarding.ts` — install-time scan that populates initial memory.
- `src/memory/research.ts` — lightweight external company research.
- `agent/channels/admin-memory.ts` — admin view/edit/delete endpoints.
