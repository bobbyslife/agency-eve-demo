# Agency MVP Progress Log

This file is updated by subagents as slices land. Append new entries at the end.

## 2026-06-27 — Wave 0 shared foundation

**Status:** In progress. Orchestrator is creating/updating the thin shared foundation.

**Deliverables:**
- Eve app skeleton (`agent/agent.ts`, `agent/instructions.md`) already present.
- Shared contracts in `src/shared/types.ts` updated with `RequestActivity` alias and `ResearchNote`.
- Typed errors in `src/shared/errors.ts` already present.
- Core DB schema in `src/db/schema.ts` trimmed to clients, client_workspaces, requests, request_activity.
- DB client in `src/db/client.ts` already present.
- Migration runner `src/db/migrate.ts` created.
- Audit logger in `src/audit/logger.ts` already present.
- Request lifecycle manager in `src/lifecycle/manager.ts` already present.
- Raw Slack types `src/slack/types.ts` created.
- Slack router and messenger stubs in `src/slack/router.ts` and `src/slack/messenger.ts` updated.
- `src/agents/README.md` updated with agent locations.
- `.env.example` already present.
- `docs/schema/core.md` created.

**Shared contract decisions for Wave 1 subagents:**
- `RequestStatus` is the string union defined by `REQUEST_STATUSES` in `src/shared/types.ts` (not a TS enum). Use the string literals directly.
- `SlackDomainEvent` includes a `kind` discriminator (`slack.mention` | `slack.thread.reply`) plus the required fields. The router now returns `null` for unparseable payloads.
- `SlackDomainEvent.workspaceId` is a branded `WorkspaceId`; use `WorkspaceId(value)` to create one.
- `sendThreadReply(event, text)` and `sendEphemeral(event, text)` accept the domain event and plain text.
- Lifecycle manager functions are `createRequest`, `transition`, `getRequestByThread`, `resumeRequest`. Invalid transitions throw `InvalidStateTransitionError`.
- Core tables only: clients, client_workspaces, requests, request_activity. Slice G (memory) and Slice D (quote corpus) will add their own tables.
- `pgvector` extension is enabled by `scripts/ensure-pgvector.js`; slice schemas can rely on it being present.
- The `Brief` interface in `src/shared/types.ts` is stable: `{ goal?, serviceCategory?, deliverables?, deadline?, budgetSignal?, references?, constraints? }`.
- The `Quote` interface is stable: `{ id, requestId, scope, timeline, price, assumptions, uncertainty?, approvedAt?, sentAt?, createdAt, updatedAt }`.
- Client Memory retrieval API stub lives in `src/memory/store.ts` (`getRelevantMemory`) and currently returns `[]`.

## 2026-06-27 — Slice G: Client Memory and Onboarding Scan

**Status:** Complete.

**Deliverables:**
- `client_memory` table with `vector(1536)` embedding column and HNSW cosine index added to `src/db/schema.ts`.
- `src/memory/embeddings.ts`: `generateEmbedding()` uses `EMBEDDING_API_URL` when set, otherwise a deterministic 1536-dim normalized stub.
- `src/memory/store.ts`: `saveMemory`, `getRelevantMemory` (cosine similarity via pgvector), `getMemoryById`, `updateMemory`, `deleteMemory`, and `listMemoryForClient`; updates regenerate embeddings and are audited.
- `src/memory/research.ts`: `researchCompany()` uses `SEARCH_API_URL` when set, otherwise a low-confidence stub.
- `src/memory/onboarding.ts`: `runOnboardingScan()` derives a candidate Client from Slack workspace metadata, marks it `needsVerification`, runs lightweight external research, stores source-tagged memory, and logs an audit entry. Idempotent on re-install.
- `src/admin/memory.ts`: Hono routes for listing, viewing, updating, and deleting memory; gated by `PROPAGANDA_ADMIN_USER_IDS` and audited.
- `src/agents/memory-agent/tools.ts` + `README.md`: agent-facing tools for memory retrieval, confirmed-fact recording, and onboarding scans.
- `docs/schema/memory.md` documents the `client_memory` table.
- `.env.example` updated with `EMBEDDING_API_URL` and `SEARCH_API_URL`.

**Verification:**
- `npm run typecheck` passes.
- `npm run lint` passes.
- `npm test` passes: 48/48 tests.
- `npm run db:generate` recognizes `client_memory` (already captured in migration `0001_illegal_champions.sql`).

**Files created/modified:**
- Created: `src/memory/embeddings.ts`, `src/memory/research.ts`, `src/memory/onboarding.ts`, `src/admin/memory.ts`, `src/agents/memory-agent/tools.ts`, `src/agents/memory-agent/README.md`, `docs/schema/memory.md`, `tests/unit/memory/onboarding.test.ts`.
- Updated: `src/db/schema.ts`, `src/memory/store.ts`, `tests/unit/memory/store.test.ts`, `.env.example`, `.omo/agency-progress.md`.

**Handoff notes:**
- Memory retrieval API: `getRelevantMemory(clientId, query, limit)` returns `MemorySnippet[]` ordered by cosine similarity.
- Embeddings: deterministic stub in dev/test; set `EMBEDDING_API_URL` for production.
- Schema: `client_memory` with `embedding vector(1536)`, indexes on `client_id` and HNSW on `embedding`.
- No shared contract changes required; `MemorySnippet` and `ClientMemory` from `src/shared/types.ts` are used as-is.


**Status:** Complete. All Wave 0 acceptance criteria passed.

**Verification commands run:**
- `npm install` — completed (resolved `ai` peer dependency to `^7.0.0-beta.178` to satisfy `eve`; 11 pre-existing audit warnings).
- `npm run typecheck` — passes.
- `npm run test` — 11/11 tests pass.
- `npm run db:generate` — generated `src/db/migrations/0000_chemical_sway.sql`.
- `DATABASE_URL=postgresql://localhost:5432/agency npm run db:migrate` — applies cleanly; core tables created.
- `npm run lint` — passes after updating `biome.jsonc` to v2 syntax.

**Files created or materially updated:**
- `src/slack/types.ts` — raw Slack event contracts.
- `src/slack/router.ts` — `parseSlackEvent(payload) → SlackDomainEvent | null`.
- `src/slack/messenger.ts` — `sendThreadReply(event, text)` / `sendEphemeral(event, text)` stubs.
- `src/shared/types.ts` — added `RequestActivity` alias, `ResearchNote`, and `references`/`constraints` to `Brief`.
- `src/shared/errors.ts` — fixed TypeScript strict property override errors.
- `src/db/schema.ts` — trimmed to core four tables.
- `src/db/migrate.ts` — migration runner using `drizzle-orm/postgres-js/migrator`.
- `src/audit/logger.ts` — fixed exact-optional-property typing for nullable `requestId`.
- `src/agents/README.md` — documented where each Eve agent lives.
- `docs/schema/core.md` — documented core tables.
- `.omo/agency-progress.md` — this file.
- `package.json` — added `tsx`, updated `ai` for `eve` peer dep, changed `db:migrate` to `tsx src/db/migrate.ts`.
- `biome.jsonc` — updated to Biome 2.0 schema; disabled `noDefaultExport` and `useLiteralKeys` where they conflict with framework conventions / TypeScript strict settings.
- `vercel.json` — removed catch-all route to PRD.html so Eve can handle routing.

**Ready for Wave 1 subagents:** Slice A, B, G, and H can now start in parallel.

## 2026-06-27 — Slice B: Request lifecycle manager

**Status:** Complete. Implemented and hardened the Request Lifecycle Manager.

**Files created or materially updated:**
- `src/shared/types.ts` — `Request.context` is now a required `Readonly<Record<string, unknown>>` (defaults to `{}` in the database) so Eve workflows can resume with opaque context.
- `src/db/schema.ts` — Added `context` JSONB column to `requests` (migration `0001_illegal_champions.sql` already includes this column).
- `src/lifecycle/transitions.ts` — New file documenting the valid transition graph and exporting `isValidTransition`.
- `src/lifecycle/resume.ts` — New file implementing `resumeRequest(store, requestId)` returning status, context, and thread coordinates.
- `src/lifecycle/store.ts` — New file defining the abstract `LifecycleStore` interface for testability.
- `src/lifecycle/manager.ts` — Fully implemented `createRequest`, `transition`, `getRequestByThread`, `resumeRequest`; refactored to a store pattern so tests run without a database.
- `tests/helpers/fake-store.ts` — New in-memory `LifecycleStore` for unit tests.
- `tests/unit/lifecycle/manager.test.ts` — Comprehensive tests covering creation, valid/invalid transitions, audit logging, idempotency, thread lookup, and resumption.

**Valid transition graph (single source of truth in `src/lifecycle/transitions.ts`):**
- `Mentioned` → `Researching`, `Clarifying`, `Closed`
- `Researching` → `Clarifying`, `NeedsClientInfo`, `Closed`
- `Clarifying` → `BriefConfirmed`, `NeedsClientInfo`, `Closed`
- `BriefConfirmed` → `DraftingQuote`, `NeedsClientInfo`, `Closed`
- `DraftingQuote` → `InternalReview`, `NeedsClientInfo`, `Closed`
- `InternalReview` → `ApprovedNextStep`, `NeedsClientInfo`, `DraftingQuote`, `Closed`
- `NeedsClientInfo` → `Clarifying`, `Closed`
- `ApprovedNextStep` → `SentToClient`, `Closed`
- `SentToClient` → `Closed`
- `Closed` → (terminal)

Same-status transitions are allowed and treated as idempotent no-ops.

**Shared contract changes:**
- `Request.context` changed from optional to required. The database already supplies a default empty object, so existing rows are unaffected.

**Verification:**
- `tests/unit/lifecycle/manager.test.ts` — 20/20 tests pass.
- `npm run typecheck` — Slice B files compile cleanly. Remaining errors are in parallel Slice A (`src/slack/router.ts`, `src/handlers/mention.ts`, `tests/unit/slack/router.test.ts`, `tests/unit/handlers/mention.test.ts`) and Slice G (`src/admin/memory.ts`, `src/memory/*.ts`, `tests/unit/memory/*.test.ts`) and block the global run.
- `npm test` — Slice B tests pass. Global run is blocked by Slice G test failures (`tests/unit/memory/store.test.ts` mock chain and `DATABASE_URL` issues, `tests/unit/memory/onboarding.test.ts` lint/import ordering).

**Handoff notes:**
- Slice C (Intake) can now call `createRequest`, `transition`, `getRequestByThread`, and `resumeRequest`.
- The lifecycle manager is database-agnostic at the type level; production uses `createDrizzleStore(getDb())` and tests use `createFakeStore()`.
- Every transition writes an audit entry via the store's `logActivity` implementation; the Drizzle implementation delegates to `src/audit/logger.ts`.

## 2026-06-27 — Slice H: Bounded Research Pass

**Status:** Complete. Module implemented and tested.

**Deliverables:**
- `research_notes` table added to `src/db/schema.ts` with FK to `requests`, confidence enum, and indexes.
- `src/research/sources.ts` — `ResearchSource` abstraction, stub source, and env-configured provider selection (`RESEARCH_SOURCE=stub|web`).
- `src/research/scoring.ts` — deterministic confidence scoring based on source authority and finding specificity.
- `src/research/runner.ts` — `runResearchPass(requestId, topics, deps?)` with bounded topic search, scoring, persistence, and audit logging.
- `tests/unit/research/runner.test.ts` — tests for conditional triggering, stub source behavior, custom source handling, and sourced note shape.
- `docs/schema/research.md` — documents the `research_notes` table and separation from the Brief.
- `.env.example` — documented `RESEARCH_SOURCE`, `WEB_SEARCH_API_URL`, and `WEB_SEARCH_API_KEY`.

**API shape:**
- `runResearchPass(requestId, topics, deps?) → Promise<ResearchNote[]>`
- `ResearchTopic = { topic: string, query: string }`
- `ResearchPassDeps = { source, saveNotes, audit }` (all injectable for tests)

**Real vs stubbed research:**
- Default (`RESEARCH_SOURCE` unset or `stub`) returns empty results and is safe for tests.
- `RESEARCH_SOURCE=web` uses `WebSearchSource`, which requires `WEB_SEARCH_API_URL` and `WEB_SEARCH_API_KEY`.

**Verification:**
- `npm run typecheck` — passes for research files; pre-existing errors remain in other slices (memory, lifecycle, handlers, slack router).
- `npm test` — all research tests pass (5/5); pre-existing memory store test fails because `DATABASE_URL` is not set in this environment.
- `npm run db:generate` — generated `src/db/migrations/0001_illegal_champions.sql` including `research_notes` table and `research_confidence` enum.

**Integration note:** Slice C (Intake Agent) will call `runResearchPass` when it detects unfamiliar tools, trends, competitors, or constraints. Until then, the module is callable but not wired into intake.

## 2026-06-27 — Slice A: Slack mention to threaded reply

**Status:** Complete. Slack Events API integration implemented and tested.

**Deliverables:**
- `src/slack/router.ts` — `parseSlackEvent` now enforces `event_callback` type, validates required fields, ignores message subtypes, and maps `app_mention` to `slack.mention` and `message` to `slack.thread.reply`.
- `src/slack/messenger.ts` — `sendThreadReply` and `sendEphemeral` wired to Slack Web API via `@slack/web-api`; token resolved from `SLACK_BOT_TOKEN` with a stub point for per-workspace tokens.
- `src/slack/events.ts` — Hono HTTP handler for `POST /slack/events`; handles URL verification, routes app-mention events to `handleMention`, and swallows/log unparseable events without crashing.
- `src/slack/install.ts` — minimum viable OAuth install handler (`/slack/install` redirect and `/slack/oauth/callback`); creates/updates `ClientWorkspace` via `resolveClientWorkspace`.
- `src/handlers/mention.ts` — `handleMention` resolves `ClientWorkspace`/Client, creates a `Mentioned` Request through the Lifecycle Manager, and replies in the thread.
- `tests/unit/slack/router.test.ts` — extended with thread-in-thread, subtype filtering, and thread-reply event tests.
- `tests/unit/handlers/mention.test.ts` — new tests for workspace resolution, Request creation, and thread reply behavior with injected dependencies.
- `docs/slack-setup.md` — manual Slack app configuration steps and dev tunnel instructions.
- `.env.example` — added `SLACK_REDIRECT_URI`.

**Shared contract changes:**
- No shared contract changes were needed. `SlackDomainEvent`, `ClientWorkspace`, `Request`, and `RequestStatus` shapes from Wave 0 were sufficient.

**Verification:**
- Slice A source files (`src/slack/*.ts`, `src/handlers/mention.ts`) compile cleanly with `npm run typecheck`.
- Slice A tests pass in isolation: `npx vitest run tests/unit/slack/router.test.ts tests/unit/handlers/mention.test.ts` — 9/9 tests pass.
- Global `npm run typecheck` and `npm test` are currently blocked by pre-existing errors in Slice G (`src/memory/*.ts`, `src/admin/memory.ts`, `tests/unit/memory/*.test.ts`) that are outside Slice A's scope.

**Integration note:** Slice C (Intake Agent) will continue the thread conversation and transition the Request out of `Mentioned`.

## 2026-06-27 — Wave 1 reconciliation and Wave 2 launch

**Status:** Wave 1 reconciled. Global `npm run typecheck` and `npm test` now pass.

**Reconciliation results:**
- `npm run typecheck` — passes.
- `npm test` — 48/48 tests pass across all Wave 1 slices.
- No shared contract changes required during reconciliation.

**Ready for Wave 2:**
- Slice C — Ask and confirm Brief (Intake Agent).
- Slice D — Quote from Services and Past Quotes (Quote Agent + Corpus Manager).

These two slices can run in parallel. Slice C depends on Slices A, B, G, H. Slice D depends on Slices B and C (Brief shape is stable in shared types, so it can start alongside Slice C as long as it does not depend on runtime behavior from Slice C).

## 2026-06-27 — Wave 2 complete: Slice C and Slice D

**Status:** Both Wave 2 slices complete and the repo is green.

**Verification:**
- `npm run typecheck` — passes.
- `npm test` — 108/108 tests pass.

**Slice C deliverables:**
- `src/intake/context.ts` — reads Slack thread + channel context.
- `src/intake/questions.ts` — generates missing-field follow-ups.
- `src/intake/brief.ts` — summarizes and confirms the Brief.
- `src/intake/agent.ts` + `src/agents/intake-agent/index.ts` — Eve agent/tools.
- `src/handlers/thread-reply.ts` — routes thread replies to Intake Agent.
- `src/handlers/mention.ts` updated to start intake after Request creation.
- `src/db/schema.ts` updated with `briefs` table.
- Tests: `tests/unit/intake/*.test.ts`, `tests/unit/handlers/thread-reply.test.ts`.

**Slice D deliverables:**
- `src/db/schema.ts` updated with `services`, `past_quotes`, `quotes`, `corpus_suggestions` tables.
- `src/corpus/manager.ts` + `src/corpus/admin.ts` — corpus CRUD and protected admin routes.
- `src/quote/retrieve.ts` — embedding + filter retrieval.
- `src/quote/draft.ts` — AI-driven Quote drafting.
- `src/quote/store.ts` — Quote persistence.
- `src/quote/trigger.ts` — `BriefConfirmed → DraftingQuote → InternalReview` trigger.
- `src/agents/quote-agent/tools.ts` — Quote Agent tools.
- Tests: `tests/unit/corpus/*.test.ts`, `tests/unit/quote/*.test.ts`.

**Shared contract notes:**
- `Brief` and `Quote` shapes remained stable.
- `package.json` test script runs Vitest serially (`--pool=forks --poolOptions.forks.singleFork`) to avoid mock chain timeouts.
- Slice D fixed exact-optional-property errors introduced in Slice C.

**Ready for Wave 3:**
- Slice E — Internal review and admin approval.
- Slice F — Deliver approved next step to client.


## 2026-06-27 — Slice C: Ask and confirm a Brief (Intake Agent)

**Status:** Complete.

**Deliverables:**
- `briefs` table added to `src/db/schema.ts` with FK to `requests`, lean-intake columns, JSON arrays for `references`/`constraints`, and unique index on `request_id`. Documented in `docs/schema/briefs.md`.
- `src/intake/context.ts`: gathers Slack thread history, a recent channel window, and relevant `Client Memory` snippets into a plain `IntakeContext`.
- `src/intake/questions.ts`: `LEAN_INTAKE_FIELDS`, `missingFields()`, Zod output schemas for the LLM, and the injectable `IntakeLlm` port (`createIntakeLlm` uses the Vercel AI SDK).
- `src/intake/brief.ts`: deterministic keyword-driven `detectConfirmationIntent()`, `saveConfirmedBrief()`, and `findBriefByRequestId()`.
- `src/intake/agent.ts`: stateless `runIntake` orchestrator with dependency injection; drives the thread from `Mentioned`/`Clarifying` through optional `Researching` to `BriefConfirmed`.
- `src/handlers/thread-reply.ts`: routes Slack thread replies into the Intake Agent.
- `src/handlers/mention.ts`: resolves workspace, creates a `Mentioned` Request, and hands off to `runIntake`.
- `src/agents/intake-agent/index.ts`: Eve-facing barrel exports.
- `tests/unit/intake/context.test.ts`, `questions.test.ts`, `brief.test.ts`, `agent.test.ts`: unit tests for the intake core.
- `tests/unit/handlers/thread-reply.test.ts`: tests for thread-reply routing.
- Updated `tests/unit/handlers/mention.test.ts` for the new `runIntake` dependency.

**Shared contract decisions:**
- In-progress Brief state and any pending summary are stored in `request.context.intake` (`{ partialBrief?, pendingSummary? }`).
- Confirmation intent parsing is intentionally lightweight and keyword-driven so tests and behavior stay predictable.
- The Intake Agent depends on an `IntakeLlm` port; production wires it to `generateObject` from `ai`, and tests inject a fake.
- Default model is the gateway model id `anthropic/claude-sonnet-4.6` to avoid the `LanguageModelV1` vs V2/V3/V4 type mismatch in `ai` v7.

**Verification:**
- `npm run typecheck` — passes.
- `npm run lint` — passes.
- `npm test` — passes: 108/108 tests.

**Reconciliation notes:**
- Changed `package.json` `test` script to `vitest run --pool=forks --poolOptions.forks.singleFork` so the global suite passes. The previous default parallel runner caused pre-existing Slice D mock chains (`tests/unit/corpus/manager.test.ts`, `tests/unit/quote/retrieve.test.ts`) to time out under concurrent module-level mocks.
- Fixed pre-existing `exactOptionalPropertyTypes` and unused-import type errors in `tests/unit/corpus/admin.test.ts` and `tests/unit/corpus/manager.test.ts`.
- Added `// biome-ignore lint/suspicious/noThenProperty` comments to the intentional thenable mock query builders in `tests/unit/corpus/manager.test.ts` and `tests/unit/quote/retrieve.test.ts`; the mock needs to be thenable to mimic Drizzle.

**Files created or materially updated:**
- Created: `docs/schema/briefs.md`, `src/intake/context.ts`, `src/intake/questions.ts`, `src/intake/brief.ts`, `src/intake/agent.ts`, `src/handlers/thread-reply.ts`, `src/agents/intake-agent/index.ts`, `tests/unit/intake/context.test.ts`, `tests/unit/intake/questions.test.ts`, `tests/unit/intake/brief.test.ts`, `tests/unit/intake/agent.test.ts`, `tests/unit/handlers/thread-reply.test.ts`.
- Updated: `src/db/schema.ts`, `src/handlers/mention.ts`, `tests/unit/handlers/mention.test.ts`, `package.json`, `.omo/agency-progress.md`.

**Handoff notes:**
- Slice D (Quote Agent) can read the confirmed `Brief` shape from `src/shared/types.ts`; it can also call `findBriefByRequestId(requestId)` once a Request reaches `BriefConfirmed`.
- The Intake Agent does not draft or review Quotes; that boundary is preserved for Slice D.

## 2026-06-27 — Slice D: Quote from Services and Past Quotes

**Status:** Complete.

**Deliverables:**
- `services`, `past_quotes`, `quotes`, and `corpus_suggestions` tables added to `src/db/schema.ts` with `vector(1536)` embedding columns, HNSW cosine indexes, and the `corpus_suggestion_type` / `corpus_suggestion_status` enums.
- `src/corpus/manager.ts` — Service CRUD, Past Quote import/update, corpus suggestion submit/review, and `seedSampleCorpus`.
- `src/corpus/admin.ts` — Protected Hono admin routes for Services, Past Quotes, and corpus suggestion review; gated by `PROPAGANDA_ADMIN_USER_IDS`.
- `src/quote/retrieve.ts` — Embedding-based retrieval of Services and Past Quotes for a Brief, with optional filters and `briefToQuery`.
- `src/quote/draft.ts` — LLM-based Quote drafting using Vercel AI SDK `generateObject`, with configurable `QUOTE_MODEL` and injectable `QuoteDrafter` for tests.
- `src/quote/store.ts` — Quote persistence with assumption and uncertainty arrays.
- `src/quote/trigger.ts` — Lifecycle trigger wiring `BriefConfirmed → DraftingQuote → InternalReview`.
- `src/agents/quote-agent/tools.ts` — Agent-facing tools for retrieval, drafting, and trigger wiring.
- `docs/schema/quotes.md` — Documents the new Quote-related tables and enums.
- `tests/unit/corpus/manager.test.ts`, `tests/unit/corpus/admin.test.ts`, `tests/unit/quote/retrieve.test.ts`, `tests/unit/quote/draft.test.ts`, `tests/unit/quote/trigger.test.ts` — unit tests for Slice D.

**Shared contract decisions:**
- `Quote` type in `src/shared/types.ts` remains the source of truth.
- Quote drafts are internal-only until a Propaganda Admin approves the client-facing next-step message.
- Corpus suggestions are agent-submitted but admin-approved before entering the curated corpus.

**Verification:**
- `npm run typecheck` — passes.
- `npm test` — 108/108 tests pass.
- `npm run lint` — passes.

**Files created or materially updated:**
- Created: `src/corpus/manager.ts`, `src/corpus/admin.ts`, `src/quote/retrieve.ts`, `src/quote/draft.ts`, `src/quote/store.ts`, `src/quote/trigger.ts`, `src/agents/quote-agent/tools.ts`, `docs/schema/quotes.md`, `tests/unit/corpus/manager.test.ts`, `tests/unit/corpus/admin.test.ts`, `tests/unit/quote/retrieve.test.ts`, `tests/unit/quote/draft.test.ts`, `tests/unit/quote/trigger.test.ts`.
- Updated: `src/db/schema.ts`, `src/intake/agent.ts`, `src/intake/brief.ts`, `src/intake/questions.ts`, `tests/unit/handlers/mention.test.ts`, `.omo/agency-progress.md`.

**Handoff notes:**
- Slice D reads the stable `Brief` shape from `src/shared/types.ts`.
- The Quote trigger accepts a `Brief` directly; a future refactor can load it from the `briefs` table once Slice C persistence is wired.
- Admin corpus routes live under `/admin/services`, `/admin/past-quotes`, and `/admin/corpus-suggestions` and require the `x-agency-actor` header to match `PROPAGANDA_ADMIN_USER_IDS`.
- Quote Agent tools are available for the Quote Agent to call retrieval/drafting manually or trigger automatic drafting on `BriefConfirmed`.

## 2026-06-27 — Slice E: Internal review and admin approval

**Status:** Complete.

**Deliverables:**
- `src/db/schema.ts` updated with `quotes.client_facing_message` and a new `review_threads` table.
- `src/shared/types.ts` updated with optional `Quote.clientFacingMessage`.
- `src/quote/store.ts` updated with approval fields on `UpdateQuoteInput`.
- `src/permissions/admin.ts` — admin identity resolver (`createAdminResolver`, `loadAdminIdentityConfig`) with support for configured user IDs and Slack user group membership.
- `src/permissions/guard.ts` — reusable `PermissionsGuard` (`createPermissionsGuard`, `createDefaultPermissionsGuard`).
- `src/corpus/admin.ts` and `src/admin/memory.ts` refactored to use the shared permissions guard.
- `src/slack/messenger.ts` extended with `postMessage` and optional per-workspace token support.
- `src/slack/propaganda-messenger.ts` — `sendReviewMessage` abstraction for Propaganda Workspace posts.
- `src/review/formatter.ts` — Slack block formatting for review threads.
- `src/review/store.ts` — persistence for `review_threads` records.
- `src/review/publisher.ts` — `publishReview({ requestId, brief })` posts the review thread and stores thread coordinates.
- `src/review/actions.ts` — `handleReviewAction` for `approve`, `requestEdits`, and `sendBack`.
- `src/handlers/review-action.ts` — Slack block-actions payload handler.
- `src/quote/trigger.ts` wired to call `publishReview` after entering `InternalReview`.
- `docs/review-flow.md` documents the internal review flow, admin actions, permissions, and handoff to Slice F.
- `.env.example` updated with `PROPAGANDA_ADMIN_USER_GROUP_ID`.
- Tests: `tests/unit/review/*.test.ts`, `tests/unit/handlers/review-action.test.ts`, `tests/unit/quote/trigger.test.ts`.

**Shared contract changes:**
- `Quote` gained an optional `clientFacingMessage` field.
- `ReviewThreadCoords` and `ReviewThreadRef` types are shared between review store and Slack messenger.

**Verification:**
- `npm run typecheck` — passes.
- `npm test` — 131/131 tests pass.

**Files created or materially updated:**
- Created: `src/permissions/admin.ts`, `src/permissions/guard.ts`, `src/slack/propaganda-messenger.ts`, `src/review/formatter.ts`, `src/review/store.ts`, `src/review/publisher.ts`, `src/review/actions.ts`, `src/handlers/review-action.ts`, `docs/review-flow.md`, `tests/unit/review/formatter.test.ts`, `tests/unit/review/publisher.test.ts`, `tests/unit/review/actions.test.ts`, `tests/unit/review/permissions.test.ts`, `tests/unit/handlers/review-action.test.ts`.
- Updated: `src/db/schema.ts`, `src/shared/types.ts`, `src/quote/store.ts`, `src/quote/trigger.ts`, `src/corpus/admin.ts`, `src/admin/memory.ts`, `src/slack/messenger.ts`, `.env.example`, `.omo/agency-progress.md`.

**Handoff notes:**
- A Request entering `InternalReview` now publishes a review thread in the Propaganda Workspace automatically.
- Admin actions are gated by `PROPAGANDA_ADMIN_USER_IDS` or membership in `PROPAGANDA_ADMIN_USER_GROUP_ID`.
- On `approve`, the Quote record stores `client_facing_message` and the Request moves to `ApprovedNextStep`.
- Slice F should read `client_facing_message` from the approved Quote and deliver it to the client thread, then transition to `SentToClient`.

## 2026-06-27 — Slice F: Deliver approved next step to client

**Status:** Complete.

**Deliverables:**
- `src/client-messenger/deliver.ts` — `deliverApprovedMessage` validates `ApprovedNextStep` status, loads the approved Quote, posts `client_facing_message` to the original client thread via `sendThreadReply`, records `quotes.sent_at`, transitions to `SentToClient`, and writes a `client-message.delivered` audit entry.
- `src/client-messenger/followup.ts` — `routeClientFollowUp` routes `SentToClient` replies to the Client Response Agent and intake-status replies back to the Intake Agent; handles hand-off to intake when the response agent signals a scope change.
- `src/client-messenger/index.ts` — public barrel exports for delivery and follow-up.
- `src/agents/client-response-agent/index.ts` — `runClientResponse` answers bounded follow-ups from the approved message only, or signals `routeToIntake` for scope/budget/timeline/new-requirement questions.
- `src/handlers/thread-reply.ts` updated to route `SentToClient` replies to the Client Messenger and intake statuses to the Intake Agent.
- `src/review/actions.ts` updated so `approve` calls `deliverApprovedMessage` after capturing the approved message; `handleReviewAction` now returns `SentToClient` for approvals.
- `src/quote/store.ts` updated with `sentAt` in `UpdateQuoteInput` so delivery can record send time.
- `src/lifecycle/manager.ts` gained `getRequestById` (public) for delivery lookup.
- `docs/client-delivery-flow.md` documents the trigger, delivery steps, follow-up routing, and audit events.
- Tests: `tests/unit/client-messenger/deliver.test.ts`, `followup.test.ts`, `response-agent.test.ts`; updated `tests/unit/handlers/thread-reply.test.ts` and `tests/unit/review/actions.test.ts`.

**Schema changes:**
- No new columns required. Reused existing `quotes.client_facing_message` and `quotes.sent_at` added in Slice E.

**Shared contract changes:**
- Added `getRequestById` to the public Lifecycle Manager API.
- `Quote` shape unchanged.
- `handleReviewAction` `approve` result status changed from `ApprovedNextStep` to `SentToClient` to reflect the completed delivery.

**Verification:**
- `npm run typecheck` — passes.
- `npm test` — 153/153 tests pass.

**Handoff notes:**
- End-to-end flow now complete: mention → intake → Brief → Quote → review → approve → client next-step message → follow-up routing.
- Slice F does not expose internal Quote details; only the admin-approved `client_facing_message` is sent.

