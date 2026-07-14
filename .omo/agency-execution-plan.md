# Agency MVP — Parallel Subagent Execution Plan

This plan runs the 8 vertical slices through parallel subagents where dependencies allow. The critical path is sequential, but memory/research slices and independent modules can run in parallel.

## Dependency map

```
Slice 1: Hello, thread
    ↓
Slice 2: Request lifecycle + schema
    ↓
Slice 3: Ask and confirm Brief
    ↓
Slice 4: Quote from corpus
    ↓
Slice 5: Internal review + approval
    ↓
Slice 6: Deliver next step

Parallel branches:
Slice 2 → Slice 7: Client Memory + onboarding
Slice 3 → Slice 8: Bounded Research Pass
```

## Phase 0 — Shared contracts (blocking all slices)

Before any subagent starts, an **Orchestrator** establishes the shared contracts. These are the interfaces every slice must respect so agents can work in parallel without breaking each other.

### 0.1 Shared contracts to define first

- **Slack Event Router contract**: shape of domain events emitted after parsing a Slack event.
  - `workspaceId`, `channelId`, `threadId`, `messageId`, `userId`, `text`, `timestamp`
- **Request Lifecycle Manager contract**: state machine API.
  - `createRequest(...) → requestId`
  - `transition(requestId, from, to, actor, note)`
  - `getRequestByThread(workspaceId, channelId, threadId)`
  - `resumeRequest(requestId)`
- **Database schema contract**: table and column names for Client, ClientWorkspace, Request, Brief, Quote, Service, PastQuote, ClientMemory, RequestActivity.
- **Client Memory retrieval contract**: `getRelevantMemory(clientId, query, limit) → snippets[]`
- **Audit Logger contract**: `log(actor, action, targetType, targetId, metadata)`
- **Slack reply contract**: `sendThreadReply(workspaceId, channelId, threadId, blocks/text)`

### 0.2 Orchestrator responsibilities

- Create the root `package.json`, Eve app skeleton, and `vercel.json`.
- Set up the shared folder structure.
- Write the shared contract types/interfaces in a single source file.
- Seed the `README.md` with run instructions.
- Create a shared `AGENTS.md` or `CONTEXT.md` consumer note for subagents.

### 0.3 Output

A runnable empty Eve app with shared types, database connection stub, and a test harness. No business logic yet.

---

## Phase 1 — Foundation (2 parallel tracks)

### Track 1A: Slice 1 — Hello, thread (1 subagent)

**Goal:** Slack mention → bot thread reply + Client/Request records.

**Subagent focus:**
- Configure Slack app and Eve Slack channel.
- Implement Slack Event Router.
- Persist minimal ClientWorkspace and Request records using the Phase 0 schema contract.
- Tests: mocked Slack mention creates thread and Request.

**Handoff to Track 1B:**
- Working `POST /slack/events` endpoint.
- `SlackEventRouter.parse(event)` returns domain event.
- `sendThreadReply(...)` helper implemented and tested.

### Track 1B: Slice 2 — Request lifecycle + schema (1 subagent)

**Goal:** Postgres schema + pgvector + Request Lifecycle Manager.

**Subagent focus:**
- Implement migrations/schema using the Phase 0 contract.
- Implement Lifecycle Manager with guards and audit logging.
- Implement resumption by thread ID.
- Tests: state transitions, invalid transitions, resumption.

**Handoff to Phase 2:**
- Database migrations runnable.
- Lifecycle Manager API stable.
- Audit Logger writes RequestActivity rows.

**Parallelism note:** Tracks 1A and 1B can run fully in parallel. They meet at the integration point where the Event Router calls `createRequest`.

---

## Phase 2 — Core intake (2 parallel tracks)

### Track 2A: Slice 3 — Ask and confirm Brief (1 subagent)

**Goal:** Intake Agent asks questions, summarizes Brief, gets client confirmation.

**Subagent focus:**
- Build Intake Agent Eve subagent with tools:
  - `readThreadContext(workspaceId, channelId, threadId)`
  - `getClientMemory(clientId, query)` — uses Slice 7 when ready, stubbed until then.
  - `confirmBrief(requestId, briefFields)`
- Implement lean intake questioning logic.
- Implement Brief confirmation flow.
- Tests: simulated Slack conversation produces confirmed Brief.

**Dependencies:** Slice 1, Slice 2.

**Handoff to Track 3A:**
- `Brief` shape stable.
- Request reaches `Brief Confirmed` status.
- Trigger event/call for Quote Agent defined.

### Track 2B: Slice 7 — Client Memory + onboarding (1 subagent)

**Goal:** Install-time Onboarding Scan + memory retrieval + admin edit/delete.

**Subagent focus:**
- Build Memory Agent.
- Implement install-time scan using Slack workspace metadata + external research.
- Implement `getRelevantMemory(clientId, query, limit)`.
- Implement memory update on confirmed facts.
- Build minimal admin endpoints/UI for viewing/editing memory.
- Tests: onboarding scan, retrieval relevance, admin edits audited.

**Dependencies:** Slice 2.

**Handoff to others:**
- `getRelevantMemory(...)` API works and returns stable snippet shape.
- Memory records have source metadata and embedding vectors.

**Parallelism note:** Track 2B runs parallel to Track 2A. The Intake Agent uses a stubbed memory retrieval until Track 2B lands, then swaps to the real implementation.

---

## Phase 3 — Quote engine (2 parallel tracks)

### Track 3A: Slice 4 — Quote from corpus (1 subagent)

**Goal:** Quote Agent drafts internal Quote from Services + Past Quotes.

**Subagent focus:**
- Build Corpus Manager admin endpoints for Services and Past Quotes.
- Seed initial Services and at least one sample Past Quote.
- Build Quote Agent retrieval + drafting logic.
- Implement uncertainty surfacing.
- Tests: Quote draft composes from corpus; lean Brief surfaces uncertainty.

**Dependencies:** Slice 3.

**Handoff to Track 3B:**
- `Quote` shape stable.
- Internal Quote stored and linked to Request.
- Review Publisher trigger defined.

### Track 3B: Slice 8 — Bounded Research Pass (1 subagent)

**Goal:** Conditional research with sourced notes.

**Subagent focus:**
- Build Research Agent.
- Detect unfamiliar terms in Brief draft.
- Run bounded external research and return sourced notes.
- Store notes linked to Request.
- Acknowledge in client thread before running.
- Tests: research runs conditionally, outputs have sources, unsupported assumptions are not Brief facts.

**Dependencies:** Slice 3.

**Handoff to others:**
- `runResearchPass(requestId, topics) → sourcedNotes[]`
- Intake Agent can consume sourced notes to improve follow-ups.

**Parallelism note:** Track 3B runs parallel to Track 3A. Research Pass is invoked from the Intake Agent path and does not block quoting.

---

## Phase 4 — Review and delivery (sequential, 2 subagents)

### Track 4A: Slice 5 — Internal review + approval (1 subagent)

**Goal:** Propaganda Workspace review thread + admin approval gates.

**Subagent focus:**
- Build Review Publisher.
- Post structured review message with Brief, Quote, assumptions, action buttons.
- Implement Permissions Guard.
- Implement Approve / Request Edits / Send Back for Client Info actions.
- Audit all admin actions.
- Tests: admin gating, thread creation, state transitions.

**Dependencies:** Slice 4.

**Handoff to Track 4B:**
- Approved client-facing next-step message passed to Client Messenger.

### Track 4B: Slice 6 — Deliver next step (1 subagent)

**Goal:** Send approved next-step message to client thread.

**Subagent focus:**
- Build Client Messenger.
- Filter internal details from client-facing message.
- Only include price/timeline/scope if admin explicitly included them.
- Update Request status to `Sent to Client` then `Closed`.
- Tests: message filtering, status transitions.

**Dependencies:** Slice 5.

---

## Subagent roster

| # | Subagent | Slice | Phase | Dependencies |
|---|----------|-------|-------|--------------|
| 0 | Orchestrator | Shared contracts | Phase 0 | None |
| 1 | Slack wiring | Slice 1 | Phase 1 | Phase 0 |
| 2 | Database + lifecycle | Slice 2 | Phase 1 | Phase 0 |
| 3 | Intake | Slice 3 | Phase 2 | Slice 1, 2 |
| 4 | Memory | Slice 7 | Phase 2 | Slice 2 |
| 5 | Quoting | Slice 4 | Phase 3 | Slice 3 |
| 6 | Research | Slice 8 | Phase 3 | Slice 3 |
| 7 | Review | Slice 5 | Phase 4 | Slice 4 |
| 8 | Messenger | Slice 6 | Phase 4 | Slice 5 |

## Coordination rules

1. **No shared code ownership fights.** The Orchestrator owns shared contracts. Subagents own slice-specific modules. If a subagent needs to change a shared contract, they must propose the change to the Orchestrator and update dependent subagents.
2. **Daily sync artifact.** Each subagent appends a one-paragraph status update to `.omo/agency-progress.md` at the end of each session.
3. **Integration branch.** Each slice merges into a shared `agency-mvp` branch only after its acceptance criteria pass and it does not break the critical path.
4. **Stubbing is allowed.** A subagent can stub a dependency that is not yet merged (e.g., Intake Agent stubs memory retrieval until Slice 7 lands), but must list the stub in their handoff notes.
5. **Tests required.** Every slice must include tests before merge. No exceptions.
6. **Human gate for Slice 4.** Because Slice 4 is HITL, a Propaganda Admin must review and approve the initial Service catalog and Past Quote seed data before Slice 5 can be considered unblocked.

## Integration milestones

1. **M1 — Ping-pong works:** Mention Agency in Slack → bot replies in thread. (Slice 1 + 2 integrated)
2. **M2 — Brief confirmed:** Client can go from mention to confirmed Brief in one thread. (Slice 3 integrated)
3. **M3 — Quote drafted:** Confirmed Brief produces internal Quote using real corpus. (Slice 4 integrated)
4. **M4 — Human loop closed:** Admin approves Quote and next step, client receives message. (Slices 5 + 6 integrated)
5. **M5 — Memory and research live:** Onboarding Scan, memory retrieval, and Research Pass all wired. (Slices 7 + 8 integrated)

## Risk mitigations

- **Risk:** Subagents disagree on shared data shapes.
  - **Mitigation:** Orchestrator locks types in Phase 0; changes require PR review.
- **Risk:** Slice 7 memory retrieval lands late and blocks Slice 3 polish.
  - **Mitigation:** Intake Agent stubs memory retrieval and ships without it; memory is a follow-up enhancement within Slice 3 after Slice 7 lands.
- **Risk:** Slice 4 HITL delay stalls the critical path.
  - **Mitigation:** Pre-seed a minimal Service catalog during Slice 4 development so integration tests can run; final admin approval is the only blocker for Slice 5.
- **Risk:** Parallel Eve agents conflict on database state.
  - **Mitigation:** Lifecycle Manager transitions are guarded and idempotent; subagents use `transition(...)` rather than direct UPDATEs.

## Definition of done for the whole plan

- [ ] Phase 0 shared contracts are written and all subagents have read them.
- [ ] Each slice has a merged PR with passing tests.
- [ ] M1–M5 integration milestones are demonstrable.
- [ ] The full flow works end-to-end in a development Slack workspace: mention → intake → Brief → Quote → admin approval → client next step.
- [ ] PRD acceptance criteria are traceable to tests or manual verification.

## First step

Start the Orchestrator subagent to set up shared contracts and the empty Eve app skeleton. Then launch Phase 1 subagents in parallel.
