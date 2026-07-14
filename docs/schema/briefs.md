# Briefs schema

This document describes the `briefs` table added by Slice C — Ask and confirm Brief.

## Tables

### `briefs`

A structured Brief produced during intake and confirmed by the client. A Request
has at most one confirmed Brief.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `request_id` | `uuid` | FK → `requests.id`. Unique per Request. |
| `goal` | `text` | What the client wants to achieve. |
| `service_category` | `text` | The broad type of work, e.g. "web build" or "brand strategy". |
| `deliverables` | `text` | What Propaganda will deliver. |
| `deadline` | `text` | Client-facing deadline or urgency signal. |
| `budget_signal` | `text` | Budget range, ceiling, or constraint signal. |
| `references` | `jsonb` | Array of links/documents the client referenced. Defaults to `[]`. |
| `constraints` | `jsonb` | Array of constraints such as tech stack, timeline, or budget. Defaults to `[]`. |
| `confirmed_at` | `timestamptz` | Set when the client confirms the Brief summary. |
| `created_at` | `timestamptz` | Auto-set on insert. |
| `updated_at` | `timestamptz` | Auto-updated on change. |

**Indexes:**

- Unique index `briefs_request_id_idx` on `request_id` enforces one Brief per Request.
- `briefs_confirmed_at_idx` on `confirmed_at` for operational queries.

## Related modules

- `src/intake/agent.ts` — Intake Agent orchestration.
- `src/intake/brief.ts` — Brief persistence and confirmation detection.
- `src/intake/questions.ts` — question generation and Brief summarization.
- `src/shared/types.ts` — shared `Brief` type.
