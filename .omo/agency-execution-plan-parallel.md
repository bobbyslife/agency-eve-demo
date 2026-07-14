# Agency MVP — Parallel Subagent Execution Plan (Revised)

This plan runs the parallel-friendly slices from `.omo/agency-slices-parallel.md` using multiple subagents at once.

## Wave 0 — Shared foundation (1 subagent, must finish first)

### Subagent 0: Orchestrator

**Goal:** Create the thin shared foundation that all other subagents build on.

**Deliverables:**
- Eve app skeleton with TypeScript
- `package.json`, `tsconfig.json`, `vercel.json`
- Shared types in `src/shared/types.ts`
- Core database schema: clients, client_workspaces, requests, request_activity
- Audit Logger contract
- Slack domain event type
- Request status enum
- `.env.example`
- Test harness with one passing test

**Acceptance criteria:**
- [ ] `npm install` works.
- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes.
- [ ] Database migration applies cleanly.

**Blocked by:** Nothing.

---

## Wave 1 — Parallel foundation slices (4 subagents)

These four subagents start immediately after Wave 0 completes. They each own a vertical slice and can work in parallel because they only depend on shared contracts.

### Subagent 1: Slack wiring

**Slice:** A — Slack mention to threaded reply

**Goal:** Make Agency respond to mentions in the Client Workspace and create threads.

**Deliverables:**
- Slack app config with least-privilege scopes
- `POST /slack/events` endpoint
- Slack Event Router that parses events into domain events
- Thread creation logic
- ClientWorkspace and Request creation on mention

**Acceptance criteria:**
- [ ] Mocked Slack mention creates a thread reply.
- [ ] ClientWorkspace and Request records are created.
- [ ] Unparseable events are logged without crashing.

**Blocked by:** Wave 0.

### Subagent 2: Lifecycle manager

**Slice:** B — Request lifecycle manager

**Goal:** Own all Request status transitions and resumability.

**Deliverables:**
- `createRequest`, `transition`, `getRequestByThread`, `resumeRequest`
- State transition guards
- Audit logging on every transition
- Resumption by thread ID

**Acceptance criteria:**
- [ ] Valid transitions succeed.
- [ ] Invalid transitions are rejected.
- [ ] Every transition writes an audit entry.
- [ ] Resumption returns current status and context.

**Blocked by:** Wave 0.

### Subagent 3: Memory agent

**Slice:** G — Client Memory and Onboarding Scan

**Goal:** Build install-time memory enrichment and relevance-bounded retrieval.

**Deliverables:**
- `client_memory` table with embeddings
- Onboarding Scan from Slack workspace metadata + external research
- `getRelevantMemory(clientId, query, limit)`
- Memory update on confirmed facts
- Minimal admin endpoints for viewing/editing memory

**Acceptance criteria:**
- [ ] Install scan creates memory with source metadata.
- [ ] Retrieval returns relevant snippets.
- [ ] Admin edits/deletes are audited.

**Blocked by:** Wave 0.

### Subagent 4: Research agent module

**Slice:** H — Bounded Research Pass

**Goal:** Build the research module that can be called from intake.

**Deliverables:**
- `research_notes` table
- `runResearchPass(requestId, topics)` function
- Sourced notes with URL, timestamp, confidence
- Bounded external research logic

**Acceptance criteria:**
- [ ] Research runs on provided topics.
- [ ] Findings include sources and confidence.
- [ ] Notes are linked to Request, not treated as facts.

**Blocked by:** Wave 0.

---

## Wave 2 — Core workflow slices (2 subagents)

### Subagent 5: Intake agent

**Slice:** C — Ask and confirm Brief

**Goal:** Carry a Request from mention to `BriefConfirmed`.

**Deliverables:**
- Intake Agent Eve subagent
- Thread context reading
- Lean follow-up question loop
- Brief summarization and confirmation
- Integration with lifecycle manager
- Stubs for memory retrieval and research pass until Wave 1 lands

**Acceptance criteria:**
- [ ] Simulated Slack conversation produces confirmed Brief.
- [ ] Missing fields trigger follow-up questions.
- [ ] Confirmed Brief moves Request to `BriefConfirmed`.
- [ ] No price/timeline/scope commitments sent.

**Blocked by:** Subagent 1 (Slack wiring), Subagent 2 (lifecycle manager).

### Subagent 6: Quote agent

**Slice:** D — Quote from Services and Past Quotes

**Goal:** Draft internal Quote from corpus.

**Deliverables:**
- `services`, `past_quotes`, `quotes` tables with embeddings
- Corpus Manager admin endpoints
- Quote Agent retrieval and drafting logic
- Uncertainty surfacing

**Acceptance criteria:**
- [ ] Admin can curate Services and Past Quotes.
- [ ] Quote drafts compose from corpus records.
- [ ] Uncertainty surfaced for lean Briefs or missing matches.

**Blocked by:** Subagent 2 (lifecycle manager), Subagent 5 (Brief shape stable).

---

## Wave 3 — Review and delivery (2 subagents, sequential)

### Subagent 7: Review publisher

**Slice:** E — Internal review and admin approval

**Goal:** Post review threads and enforce admin approval.

**Deliverables:**
- Review Publisher for Propaganda Workspace
- Permissions Guard
- Approve / Request Edits / Send Back actions
- Audit logging

**Acceptance criteria:**
- [ ] Review thread created with Brief, Quote, assumptions, buttons.
- [ ] Only admins can trigger actions.
- [ ] Send Back reopens intake.
- [ ] Approve captures client-facing message text.

**Blocked by:** Subagent 6 (Quote shape stable).

### Subagent 8: Client messenger

**Slice:** F — Deliver approved next step

**Goal:** Send approved message back to client thread.

**Deliverables:**
- Client Messenger
- Internal detail filtering
- Status transition to `SentToClient` and `Closed`

**Acceptance criteria:**
- [ ] Approved message posted in original thread.
- [ ] Internal details filtered out.
- [ ] Price/timeline/scope only if admin included them.

**Blocked by:** Subagent 7.

---

## Integration order

1. Merge Wave 0 first.
2. Run Wave 1 subagents in parallel.
3. Merge Wave 1 results into `agency-mvp` branch.
4. Run Wave 2 subagents in parallel.
5. Merge Wave 2 results.
6. Run Wave 3 subagents sequentially.
7. Merge Wave 3 results.
8. Run end-to-end test in a development Slack workspace.

## Coordination rules

1. **Shared contracts are locked in Wave 0.** If a subagent needs to change a shared type, they must propose the change and get it merged before dependent subagents update.
2. **Each subagent owns its slice.** They create the files, tests, and documentation for that slice.
3. **Stubbing is allowed.** If a dependency is not merged, stub it and document the stub location.
4. **Daily progress updates.** Each subagent appends a one-paragraph status to `.omo/agency-progress.md` at the end of each session.
5. **Tests required before merge.** No slice merges without passing tests.
6. **HITL gate for Slice D.** A Propaganda Admin must review and approve the initial Service catalog and Past Quote seed data.

## Communication protocol between subagents

### Data shapes that must stay stable

- **SlackDomainEvent**: `{ workspaceId, channelId, threadId, messageId, userId, text, timestamp }`
- **Brief**: `{ goal, serviceCategory, deliverables, deadline, budgetSignal, references?, constraints? }`
- **Quote**: `{ scope, timeline, priceRange, assumptions, confidence }`
- **MemorySnippet**: `{ id, clientId, content, source, createdAt }`
- **ResearchNote**: `{ requestId, topic, finding, url, confidence, createdAt }`

### APIs that subagents expose/consume

- Slack Event Router: `parseSlackEvent(event) → SlackDomainEvent`
- Slack Messenger: `sendThreadReply(event, text/blocks) → void`
- Lifecycle Manager: `createRequest(...)`, `transition(...)`, `getRequestByThread(...)`, `resumeRequest(...)`
- Memory Store: `getRelevantMemory(clientId, query, limit) → MemorySnippet[]`
- Research Runner: `runResearchPass(requestId, topics) → ResearchNote[]`

## Risk mitigations

- **Risk:** Subagents change shared types in incompatible ways.
  - **Mitigation:** Types are locked in Wave 0. Changes require Orchestrator review and update of `.omo/agency-shared-contracts.md`.
- **Risk:** Wave 1 subagents finish at different times and block Wave 2.
  - **Mitigation:** Subagent 5 (Intake) can use stubs for Slack wiring and memory/research until Wave 1 lands. Subagent 6 (Quote) can stub the Brief input.
- **Risk:** Schema conflicts between slices.
  - **Mitigation:** Each slice owns its own tables beyond the core four. Slice owners document their tables in `docs/schema/[slice].md`.
- **Risk:** Human curation delay for Slice D.
  - **Mitigation:** Pre-seed sample Services and Past Quotes during development. Final approval is the only blocker for Slice E.

## Definition of done

- [ ] Wave 0 merged and all typechecks/tests passing.
- [ ] All Wave 1 slices merged with passing tests.
- [ ] All Wave 2 slices merged with passing tests.
- [ ] All Wave 3 slices merged with passing tests.
- [ ] End-to-end flow works: mention → intake → Brief → Quote → review → approval → client next step.
- [ ] Memory retrieval and Research Pass are wired into intake.
- [ ] `.omo/agency-progress.md` reflects completion of all slices.

## First step

Launch the Orchestrator subagent (Wave 0) to create the shared foundation. Once it completes, launch the four Wave 1 subagents in parallel.
