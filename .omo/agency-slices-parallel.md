# Agency MVP — Parallel-Friendly Vertical Slices

Parent initiative: Agency MVP — request-to-reviewed-next-step flow.

This version restructures the original 8 slices so multiple subagents can work in parallel after a thin shared foundation. Each vertical slice owns its own schema, behavior, and tests, and integrates through shared contracts defined in Slice 0.

---

## Slice 0 — Shared foundation and contracts

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** The absolute minimum shared foundation that every other slice depends on. This includes the Eve app skeleton, TypeScript config, shared types/interfaces, and the smallest possible database schema: Client, ClientWorkspace, Request, RequestActivity. No business logic. No agent behavior.

**Why this blocks everything:** Other slices need stable data shapes and a place to persist their records. By keeping this foundation thin, we minimize the bottleneck.

**Acceptance criteria:**
- [ ] Vercel Eve app skeleton runs locally.
- [ ] `package.json`, `tsconfig.json`, and `vercel.json` exist and work.
- [ ] Shared types defined in `src/shared/types.ts`: Slack domain event shape, Client, ClientWorkspace, Request, RequestStatus enum, RequestActivity.
- [ ] RequestStatus enum: Mentioned, Researching, Clarifying, BriefConfirmed, DraftingQuote, InternalReview, NeedsClientInfo, ApprovedNextStep, SentToClient, Closed.
- [ ] Core tables exist: clients, client_workspaces, requests, request_activity.
- [ ] Audit Logger contract exists and writes to request_activity.
- [ ] `npm install`, typecheck, and at least one test pass.
- [ ] `.env.example` documents required environment variables.

**Blocked by:** None — start first.

**User stories covered:** Foundation only.

---

## Slice A — Slack mention to threaded reply

**Type:** AFK

**What to build:** The Slack Events API integration and thread creation. When Agency is mentioned in an invited Client Workspace channel, it replies in a thread. A ClientWorkspace and Request are created if they do not exist.

**Why this is independent:** It only needs the core tables from Slice 0 and the Slack domain event type. It does not need the lifecycle manager or any agent logic.

**Acceptance criteria:**
- [ ] Slack app configured with least-privilege scopes.
- [ ] `POST /slack/events` receives and parses app-mention events.
- [ ] Mentions outside a thread create a thread reply.
- [ ] ClientWorkspace and Request records are created/resolved.
- [ ] Slack-specific parsing isolated in Slack Event Router.
- [ ] Tests verify thread creation from mocked Slack events.

**Blocked by:** Slice 0.

**User stories covered:** 1, 2.

---

## Slice B — Request lifecycle manager

**Type:** AFK

**What to build:** The state machine module that owns Request status transitions and resumability. Other slices call this module instead of updating Request status directly.

**Why this is independent:** It operates only on the core `requests` and `request_activity` tables from Slice 0. It defines a stable API that intake, quoting, review, and messenger slices will use.

**Acceptance criteria:**
- [ ] `createRequest(...)` creates a Request in `Mentioned` status.
- [ ] `transition(requestId, from, to, actor, note)` enforces valid transitions.
- [ ] `getRequestByThread(workspaceId, channelId, threadId)` returns current Request state.
- [ ] `resumeRequest(requestId)` returns status and latest context.
- [ ] Invalid transitions are rejected with typed errors.
- [ ] Every transition writes an audit entry.
- [ ] Tests cover valid/invalid transitions and resumption.

**Blocked by:** Slice 0.

**User stories covered:** 23.

---

## Slice C — Ask and confirm Brief

**Type:** AFK

**What to build:** Intake Agent that takes a Request from `Mentioned`/`Clarifying` to `BriefConfirmed`. Reads thread context, asks lean follow-ups, summarizes Brief, gets client confirmation. Calls the lifecycle manager from Slice B.

**Why this is independent of quoting/review:** It produces a `Brief` value and updates Request status. It does not need Quote Agent or review logic. It uses memory retrieval from Slice G when available, but can stub it.

**Acceptance criteria:**
- [ ] Reads message, thread, small channel window, and memory snippets.
- [ ] Asks follow-ups until goal, service category, deliverables, deadline, budget signal are collected.
- [ ] Summarizes Brief in-thread and asks client to confirm/correct.
- [ ] On confirmation, Request moves to `BriefConfirmed`.
- [ ] Does not mention price/timeline/scope commitments.
- [ ] Tests simulate Slack conversations and verify confirmed Brief output.

**Blocked by:** Slice A (thread reply), Slice B (lifecycle manager).

**User stories covered:** 3, 4.

---

## Slice D — Quote from Services and Past Quotes

**Type:** HITL

**What to build:** Quote Agent + Corpus Manager. Admin curates Services and Past Quotes. Given a `BriefConfirmed` Request, the Quote Agent retrieves relevant corpus records and drafts an internal Quote. Defines its own `services`, `past_quotes`, and `quotes` tables.

**Why this is independent:** It only consumes the Brief and Request status from Slice C. It does not need review or messenger logic.

**Acceptance criteria:**
- [ ] Admin can CRUD Services and import Past Quotes.
- [ ] `services` and `past_quotes` tables with embedding columns exist.
- [ ] Quote Agent retrieves relevant records via embeddings/filters.
- [ ] Drafts Quote with scope, timeline, price/range, assumptions.
- [ ] Stores Quote linked to Request; internal only.
- [ ] Surfaces uncertainty for lean Briefs or missing matches.
- [ ] Tests verify Quote composition and uncertainty handling.

**Blocked by:** Slice B (lifecycle manager), Slice C (Brief shape confirmed).

**User stories covered:** 8, 12, 25.

---

## Slice E — Internal review and admin approval

**Type:** AFK

**What to build:** Review Publisher + Permissions Guard. Posts review message to Propaganda Workspace. Handles Approve, Request Edits, Send Back for Client Info. Defines its own admin-role check.

**Why this is independent:** It consumes the Quote from Slice D and transitions status via Slice B. It does not need Client Messenger logic until approval.

**Acceptance criteria:**
- [ ] Creates internal review thread when Quote is drafted.
- [ ] Review message includes Brief, Quote, assumptions, action buttons.
- [ ] Only configured admins can trigger actions.
- [ ] Request Edits regenerates Quote.
- [ ] Send Back moves Request to `NeedsClientInfo` and reopens Intake.
- [ ] Approve captures approved client-facing message text.
- [ ] All actions audited.
- [ ] Tests verify gating and state transitions.

**Blocked by:** Slice D.

**User stories covered:** 9, 10, 11, 24.

---

## Slice F — Deliver approved next step to client

**Type:** AFK

**What to build:** Client Messenger. Sends the approved client-facing message to the original thread, filters internal details, and updates status.

**Why this is independent:** It only needs the approved message text and original thread metadata.

**Acceptance criteria:**
- [ ] Posts approved next-step message in original client thread.
- [ ] Filters internal corpus details and admin discussion.
- [ ] Price/timeline/scope only appear if admin explicitly included them.
- [ ] Moves Request to `SentToClient`, then `Closed`.
- [ ] Tests verify filtering and transitions.

**Blocked by:** Slice E.

**User stories covered:** 6, 7.

---

## Slice G — Client Memory and Onboarding Scan

**Type:** AFK

**What to build:** Memory Agent + Onboarding Scan + memory admin tools. Defines its own `client_memory` table with embeddings. Derives Client identity on install, runs lightweight external research, stores memory, retrieves relevant snippets.

**Why this is independent:** It only needs the core `clients` and `client_workspaces` tables. It provides a retrieval API (`getRelevantMemory`) that other slices call.

**Acceptance criteria:**
- [ ] `client_memory` table with embedding column exists.
- [ ] Install scan derives Client identity from Slack workspace metadata.
- [ ] Runs lightweight external company research.
- [ ] Stores initial memory summary with source metadata.
- [ ] Client marked as needing verification.
- [ ] `getRelevantMemory(clientId, query, limit)` returns snippets.
- [ ] Memory updates only from confirmed facts with source attribution.
- [ ] Admins can edit/delete memory; changes audited.
- [ ] Tests cover retrieval, source tagging, and admin edits.

**Blocked by:** Slice 0. Can run parallel to Slices A–F.

**User stories covered:** 5, 13, 15, 16, 17, 20, 21, 22.

---

## Slice H — Bounded Research Pass

**Type:** AFK

**What to build:** Research Agent. Detects unfamiliar context, runs bounded external research, returns sourced notes linked to Request.

**Why this is independent:** It is triggered from Intake Agent (Slice C) but can be developed in parallel as a callable module. It defines its own `research_notes` table.

**Acceptance criteria:**
- [ ] `research_notes` table exists.
- [ ] Accepts bounded topics and returns sourced findings.
- [ ] Findings include URL, timestamp, confidence.
- [ ] Notes linked to Request, not merged as Brief facts.
- [ ] Intake Agent acknowledges in thread before running.
- [ ] Tests verify conditional triggering and source handling.

**Blocked by:** Slice C for integration, but module can be built in parallel after Slice 0.

**User stories covered:** 18, 19.

---

## Parallel execution groups

After Slice 0 is done, subagents can work in these parallel waves:

### Wave 1 (parallel)
- Slice A — Slack mention to threaded reply
- Slice B — Request lifecycle manager
- Slice G — Client Memory and Onboarding Scan
- Slice H — Bounded Research Pass (module only; integration waits for Slice C)

### Wave 2 (parallel)
- Slice C — Ask and confirm Brief (depends on A, B)
- Slice D — Quote from corpus (depends on B, C)

### Wave 3 (sequential)
- Slice E — Internal review and approval (depends on D)
- Slice F — Deliver approved next step (depends on E)

## Notes on integration

- Slice C uses memory retrieval from Slice G. Until Slice G is merged, Slice C stubs `getRelevantMemory` to return an empty array.
- Slice C uses Research Pass from Slice H. Until Slice H is integrated, Slice C skips the research branch.
- Slice D reads the Brief shape produced by Slice C. The Brief interface must be stable before Slice D starts.
- Slice E reads the Quote shape produced by Slice D. The Quote interface must be stable before Slice E starts.
- Slice F reads the approved client-facing message text produced by Slice E.

## Dependency graph

```
Slice 0 (shared foundation)
    ├── Slice A (Slack reply)
    ├── Slice B (lifecycle)
    ├── Slice G (memory)
    └── Slice H (research module)

Slice A + Slice B → Slice C (intake → Brief)
Slice B + Slice C → Slice D (quote)
Slice D → Slice E (review)
Slice E → Slice F (messenger)
Slice C integrates Slice H
Slice C integrates Slice G
```
