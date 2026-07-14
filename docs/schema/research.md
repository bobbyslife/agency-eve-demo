# Research schema

This document describes the `research_notes` table added by Slice H — Bounded
Research Pass.

## Tables

### `research_notes`

Sourced findings from a bounded Research Pass. Notes are linked to a Request but
are kept separate from the Brief so that external assumptions are not treated
as client-confirmed facts.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid` | Primary key. |
| `request_id` | `uuid` | FK → `requests.id`. |
| `topic` | `text` | The bounded topic that was researched. |
| `finding` | `text` | Summary of the sourced finding. |
| `url` | `text` | Source URL, nullable. |
| `confidence` | `research_confidence` | `high`, `medium`, or `low`. |
| `created_at` | `timestamptz` | Auto-set. |

**Indexes:**
- `research_notes_request_id_idx` on `request_id`.
- `research_notes_topic_idx` on `topic`.

## Enums

### `research_confidence`

- `high`
- `medium`
- `low`

## Notes

- Research Notes are intentionally not part of the `briefs` table. The Intake
  Agent may reference them when forming follow-up questions, but it must not
  merge them into the confirmed Brief as facts.
- The Research Pass is bounded: it only researches the topics explicitly passed
  to `runResearchPass`.
