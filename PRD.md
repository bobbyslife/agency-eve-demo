# Agency PRD

Parent initiative: Agency MVP — request-to-reviewed-next-step flow

## Problem Statement

Clients ask Propaganda for work inside Slack using informal, fragmented language. Before Propaganda can respond with a reliable scope, timeline, or price, someone has to translate that messy ask into a structured Brief, find the right Service context, compare it to Past Quotes, draft a Quote, and get internal approval. Doing this manually is slow, inconsistent, and easy to scope wrong. Agency needs to automate the clarification and drafting workflow while keeping Propaganda in control of every client-facing commitment.

## Solution

Agency is a Slack-native concierge built on Vercel Eve. A Client installs Agency in their Client Workspace. When a user mentions Agency in an invited channel, the bot replies in a dedicated thread, asks clarifying questions, confirms a Brief, and triggers an internal Quote draft. A Propaganda Admin reviews the draft in the Propaganda Workspace, approves or edits the Quote and the client-facing next step, and Agency sends the approved message back to the client thread. Client Memory and Past Quotes make future intake and quoting faster and more accurate, but only Propaganda decides what the client actually sees.

## User Stories

> **Living reference:** the full, code-grounded catalog of personas, user
> stories, and flow diagrams lives in
> [`docs/user-stories-and-flows.md`](docs/user-stories-and-flows.md). The stories
> below are the original MVP framing; the "Shipped since the MVP spec" subsection
> at the end reconciles them with what is now built.

### Client users

1. As a client user, I want to mention Agency in my Slack channel so that I can ask for help without leaving Slack.
2. As a client user, I want Agency to reply in a thread so that the main channel stays uncluttered.
3. As a client user, I want Agency to ask me focused follow-up questions so that the Brief captures what I actually need.
4. As a client user, I want Agency to confirm what it understood before involving Propaganda so that I can correct mistakes early.
5. As a client user, I want Agency to remember what my company has discussed before so that I do not have to repeat context.
6. As a client user, I want to receive a clear next-step message from Agency after Propaganda has reviewed my request so that I know what happens next.
7. As a client user, I want Agency to ask for missing information if Propaganda needs more detail so that the quote is grounded in real requirements.

### Propaganda Admins

8. As a Propaganda Admin, I want Agency to draft a Brief and Quote from a Service catalog and Past Quotes so that I have a starting point for review.
9. As a Propaganda Admin, I want to review and edit the Quote in the Propaganda Workspace so that I can adjust scope, timeline, price, and assumptions before anything goes to the client.
10. As a Propaganda Admin, I want to approve both the internal Quote and the client-facing next step so that Agency never sends a commitment without my sign-off.
11. As a Propaganda Admin, I want to send a request back for more client clarification so that the intake loop can reopen cleanly.
12. As a Propaganda Admin, I want to curate the Service catalog and Past Quotes so that the Quote Agent retrieves trustworthy pricing authority.
13. As a Propaganda Admin, I want to view and edit Client Memory so that I can remove stale or incorrect facts.
14. As a Propaganda Admin, I want to see the status of every active Request so that I know what is waiting on me or the client.

### Install/setup

15. As a Propaganda team member, I want Agency to install silently in a Client Workspace so that onboarding does not create friction.
16. As a Propaganda team member, I want Agency to derive an initial Client identity from Slack workspace metadata so that memory and Requests attach to the right organization.
17. As a Propaganda Admin, I want to correct a Client identity after installation so that the wrong company is not researched or quoted.

### Research and memory

18. As an intake workflow, I want a Research Pass to run only when the Request references unfamiliar tools, trends, competitors, or constraints so that follow-up questions are sharp without slowing down simple asks.
19. As a Research Pass, I want to store findings as sourced notes with confidence and URLs so that the Brief does not treat external assumptions as client-confirmed facts.
20. As a Memory Agent, I want to run a lightweight Onboarding Scan at install time so that the first Request already has basic company context.
21. As a Memory Agent, I want to update Client Memory only from confirmed conversation facts so that memory stays accurate and auditable.
22. As an Intake Agent, I want to retrieve only relevant Client Memory snippets for the current thread so that older, unrelated facts do not distort the Brief.

### Operations

23. As the system, I want to track explicit Request statuses in the database so that Eve workflows can resume Slack conversations after crashes or delays.
24. As the system, I want to enforce that only configured Propaganda Admins can approve client-facing messages so that approvals are auditable.
25. As the system, I want to keep approved Quotes as business history so that future Past Quote retrieval improves over time.

### Shipped since the MVP spec

These stories reflect surfaces the code now supports beyond the original 25.
See [`docs/user-stories-and-flows.md`](docs/user-stories-and-flows.md) for the
per-persona flows.

26. As a client user, I want to run `/requests` to see my workspace's active Requests and their lifecycle status (only my own workspace's Requests).
27. As a client user, I want to run `/quote` and open the hosted **Quote page** to retrieve my quote, with access re-checked server-side. *(Note: the PDF pipeline — `src/quote/pdf/*` and the `quote-pdf-action.ts` "Get the PDF" button with its cross-workspace access check — is fully written but currently **disconnected/commented out**; hosted pages are the live delivery path. The PDF path is intentionally parked and slated to return in future.)*
28. As a client user, I want to DM Agency during onboarding to give company context conversationally, and not be re-onboarded once complete.
29. As a client user, I want the approved quote delivered as a hosted, inline **Quote page** (with unfurl/OG metadata) rather than a downloaded file.
30. As a Propaganda Admin, I want to preview the exact client-facing page attached to the review thread before I approve. *(PDF preview attachment is part of the parked PDF pipeline noted above; the hosted page is the live preview surface.)*
31. As a Propaganda Admin, I want `/pipeline` (gated to the review channel + admins) to see every Client's active Requests, and `/quote` to fetch any Client's quote for inspection.
32. As a Vendor, I want to be matched to a Brief via my Vendor Services, with Propaganda acting as the default "house" vendor so a Brief always gets at least one Quote. *(Vendor notification / self-service submission is specified in `docs/plans/vendor-quote-notification-flow.md` but not yet built.)*

## Implementation Decisions

### Runtime and agents

- Agency will use Vercel Eve as the primary agent runtime for Slack channels, subagents, durable workflows, database tools, and human approval gates (ADR-0001).
- The product is split into four specialized agents (ADR-0002):
  - **Intake Agent** owns client-facing Slack threads: context gathering, clarifying questions, Brief confirmation, and client handoff.
  - **Research Agent** runs bounded Research Passes when unfamiliar tools, trends, competitors, or deliverables appear in a Request.
  - **Memory Agent** handles install-time Onboarding Scans, Client Memory retrieval, and memory updates.
  - **Quote Agent** retrieves Services and Past Quotes and drafts the internal Quote for Propaganda review.
- Claude models may power reasoning through the model layer, but Claude Managed Agents do not own the main conversation lifecycle.

### Slack topology

- The client-facing bot lives in the Client Workspace; the internal review workflow lives in the Propaganda Workspace.
- The bot reads and responds only in channels it has been invited to.
- When mentioned outside a thread, the bot creates a thread from the mention and keeps all future intake messages in that thread.
- One Slack thread maps to one active Request. If a separate ask appears, the agent creates a new Request and, when needed, a new thread.
- For context on a Request, the Intake Agent reads the mention message, the thread, a small recent channel window, and relevant Client Memory snippets.

### Request lifecycle and data model

- The database owns the observable Request lifecycle (ADR-0006). Statuses: Mentioned, Researching, Clarifying, Brief Confirmed, Drafting Quote, Internal Review, Needs Client Info, Approved Next Step, Sent to Client, Closed.
- Eve workflows provide durable execution, but the database is the source of truth for resuming conversations and operational reporting.
- Storage uses Postgres with pgvector for embeddings and structured records together (ADR-0003).
- Core entities: Client, Client Workspace, Request, Brief, Quote, Service, Past Quote, Client Memory, Request Activity/Audit.

### Modules and interfaces

- **Slack Event Router** (deep module): consumes Slack events, resolves Client/Request identity, enforces thread creation, and emits domain commands. Keeps Slack-specific formatting separate from business logic.
- **Request Lifecycle Manager** (deep module): handles status transitions, guards invalid state changes, and persists events so workflows can resume.
- **Intake Agent**: conversational subagent with tools to read Slack context, retrieve memory, confirm Brief fields, and request Research Passes.
- **Research Agent**: subagent that runs bounded external research and returns structured sourced notes (URL, confidence, timestamp). Never writes to the Brief as fact.
- **Memory Agent**: subagent that runs Onboarding Scans, stores Client Memory with source metadata, retrieves relevant snippets, and updates memory only on confirmed facts.
- **Quote Agent**: subagent that retrieves Services and Past Quotes via embeddings and structured filters, then drafts an internal Quote with scope, timeline, price, and assumptions.
- **Review Publisher**: posts the structured internal review message to the Propaganda Workspace thread, handles Approve/Request Edits actions, and enforces admin identity.
- **Client Messenger**: sends the approved client-facing next-step message to the original client thread, carrying a link to the Quote's hosted page (generated and hosted before the link is posted); never exposes internal Past Quote details or admin discussion.
- **Corpus Manager**: minimal admin interface for curating Services and approved Past Quotes.
- **Admin & Permissions Guard**: identifies configured Propaganda Admins and gates approval actions.
- **Audit Logger**: records every client-facing send, Quote approval, memory update, and broad data action with source metadata.

### Human control and safety

- Agency never automatically commits Propaganda to scope, price, timeline, partner introductions, contract terms, payment terms, broad Slack ingestion, or unaudited memory updates (ADR-0004).
- The Quote is internal by default. The client receives an approved next-step message, and price/timeline are included only when the Propaganda Admin explicitly puts them in the client-facing draft.
- Only configured Propaganda Admins or an approved Slack user group can approve client-facing messages.

### Memory and research

- Client Memory belongs to exactly one Client.
- Memory retrieval is relevance-bounded; only top snippets for the current thread are used.
- Onboarding Scans are lightweight: Slack workspace metadata plus external company research, not a full Slack dump (ADR-0005).
- Raw Slack excerpts are minimized and stored only as necessary source citations.
- Client Memory entries are editable/deletable by Propaganda Admins with audit history.

### Quote corpus

- Services and Past Quotes are admin-curated. Agents may suggest additions, but nothing enters the quote corpus until approved.
- Only final approved Quotes become Past Quotes; rejected drafts stay attached to the Request for audit only.

### MVP scope

- The MVP proves the full Request-to-reviewed-next-step loop before deep investments in onboarding memory or research breadth.
- Sequence: Slack mention → threaded intake → lean Brief confirmation → Quote Agent draft → internal Slack review → admin approval → client next-step message.

## Testing Decisions

- Tests should focus on external behavior, not implementation details.
- **Request Lifecycle Manager**: test valid and invalid state transitions and resumption logic with mocked persistence.
- **Slack Event Router**: test that mentions create threads, map to Clients/Requests, and route to the right status.
- **Intake Agent**: test that it produces a confirmed Brief from a simulated Slack conversation and asks follow-ups when required fields are missing.
- **Quote Agent**: test that Quote drafts compose scope/timeline/price from retrieved Services and Past Quotes; mock LLM/tool outputs.
- **Review Publisher / Client Messenger**: test message formatting and that approval gates only pass for configured admins.
- **Memory Agent**: test that onboarding scans create source-tagged memory, that confirmed facts update memory, and that retrieval returns only relevant snippets.
- **Permissions Guard**: test that non-admin actions are rejected and admin actions are logged.
- Prior art: there is no existing test suite in this repo; tests should be added alongside each module from the start.

## Out of Scope

- Partner marketplace or automatic partner introductions.
- Client self-serve memory dashboard.
- Full web dashboard for request/corpus management (minimal admin tools only).
- Legal, contract, or payment processing.
- Broad workspace-wide Slack history ingestion.
- Claude Managed Agents as the primary runtime.
- Voice/video or real-time messaging outside Slack.
- Multi-workspace Client identity beyond one Client Workspace per Client in v1.

## Further Notes

- The primary goal is to get Propaganda hired, not to return a list of partner options.
- The system should feel conversational to the client but leave every commitment decision to a Propaganda Admin.
- Research findings should improve question quality, not silently rewrite the Brief.
- All durable state lives in Postgres; Eve provides execution resilience.
