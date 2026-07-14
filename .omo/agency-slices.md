# Agency MVP — Vertical Slices

Parent initiative: Agency MVP — request-to-reviewed-next-step flow.

---

## Slice 1 — Hello, thread: Slack mention to first bot reply

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A working Vercel Eve app connected to Slack that receives app-mention events in an invited Client Workspace channel and replies in a thread. When a user mentions Agency outside a thread, the bot creates a thread from that mention. The system persists a minimal Client Workspace and Request record so the conversation can be resumed.

This slice cuts through the Eve runtime, Slack Events API, the Slack Event Router module, and the initial database records. It does not yet ask clarifying questions or draft Quotes; it only proves the client can talk to Agency and Agency responds in the right place.

**Acceptance criteria:**
- [ ] Vercel Eve app runs locally and receives Slack events via a development tunnel.
- [ ] Slack app is configured with least-privilege scopes: app mentions, thread replies, and channel history only for invited channels.
- [ ] A mention in an invited channel is parsed into a domain event containing team ID, channel ID, user ID, message text, and thread ID.
- [ ] If the mention is not already in a thread, the bot replies to the mention to create a thread and continues the conversation in that thread.
- [ ] A Client Workspace record is created or resolved from Slack workspace metadata.
- [ ] A Request record is created with status `Mentioned`.
- [ ] Slack-specific formatting is isolated in the Slack Event Router; downstream modules receive plain domain commands.
- [ ] Unparseable events are logged and do not crash the app.
- [ ] Tests verify thread creation and Request record creation from a mocked Slack mention event.

**Blocked by:** None — can start immediately.

**User stories covered:** 1, 2

---

## Slice 2 — Request lifecycle and resumability

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A Postgres-backed Request Lifecycle Manager that owns Request status transitions and resumability. The database becomes the source of truth for business state; Eve workflows consult it to resume Slack conversations after restarts or delays. This slice also establishes the initial schema for Client, ClientWorkspace, Request, Brief, Quote, Service, PastQuote, ClientMemory, and RequestActivity, plus pgvector extension setup.

**Acceptance criteria:**
- [ ] Postgres database is provisioned with the pgvector extension enabled.
- [ ] Tables exist for Client, ClientWorkspace, Request, Brief, Quote, Service, PastQuote, ClientMemory, and RequestActivity.
- [ ] ClientMemory and PastQuote have embedding columns for vector search.
- [ ] Relationships match the domain model: a Client owns Workspaces and Memory; a Request belongs to a Client Workspace and produces a Brief and Quote; a Service and Past Quote inform Quotes.
- [ ] Status enum exists with all states: Mentioned, Researching, Clarifying, Brief Confirmed, Drafting Quote, Internal Review, Needs Client Info, Approved Next Step, Sent to Client, Closed.
- [ ] The Lifecycle Manager exposes functions to transition between states with guards (e.g., cannot move from Mentioned directly to Approved Next Step).
- [ ] Each transition records an audit entry with actor, timestamp, and optional note.
- [ ] A Request can be resumed by its client thread identifier, returning current status and latest context.
- [ ] Migrations or schema definition files are version-controlled and runnable in local development.
- [ ] Tests cover valid transitions, invalid transitions, resumption after simulated restart, and basic vector similarity search.

**Blocked by:** Slice 1

**User stories covered:** 23

---

## Slice 3 — Ask and confirm a Brief

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** An Intake Agent that carries a client thread from first mention to a confirmed Brief. The agent reads thread history, a small recent channel window, and any existing Client Memory; asks focused follow-up questions until the lean intake set is complete (goal/outcome, service category, deliverables, deadline/urgency, budget signal); summarizes the Brief in-thread; and waits for the client to confirm or correct it. Once confirmed, the Request moves to `Brief Confirmed`.

**Acceptance criteria:**
- [ ] Given a mention or thread reply, the Intake Agent reads the message, thread history, a small recent channel window, and relevant Client Memory snippets.
- [ ] The agent asks focused follow-up questions until the lean intake set is complete.
- [ ] The agent summarizes the Brief in-thread and asks the client to confirm or correct it.
- [ ] Once confirmed, the Request status moves to `Brief Confirmed`.
- [ ] The agent does not draft or mention price, timeline, or scope commitments without Propaganda approval.
- [ ] Tests simulate Slack conversations and verify the agent asks missing questions and produces a confirmed Brief.

**Blocked by:** Slice 2

**User stories covered:** 3, 4

---

## Slice 4 — Quote from Services and Past Quotes

**Type:** HITL — requires human curation of the initial quote corpus before the slice is useful.

**What to build:** A Quote Agent and a minimal Corpus Manager. A Propaganda Admin curates the initial Service catalog and imports approved Past Quotes through the Corpus Manager. Given a confirmed Brief, the Quote Agent retrieves relevant Services and Past Quotes via embeddings and structured filters, then drafts an internal Quote containing scope, timeline, price/range, and assumptions. The draft is internal only and not visible to the client.

**Acceptance criteria:**
- [ ] Propaganda Admins can create, update, and deactivate Services (name, description, typical deliverables, price/timeline signals).
- [ ] Propaganda Admins can import approved Quotes as Past Quotes, including scope summary, final price, timeline, and tags.
- [ ] The Quote Agent accepts a confirmed Brief and retrieves relevant Services and Past Quotes.
- [ ] The agent drafts a Quote with scope, timeline, price/range, and assumptions.
- [ ] The draft Quote is stored and linked to the Request; it is not visible to the client.
- [ ] The agent surfaces uncertainty when the Brief is too lean or no matching Past Quote exists.
- [ ] Tests verify that Quote drafts compose from retrieved corpus records and that uncertainty is surfaced appropriately.

**Blocked by:** Slice 3

**User stories covered:** 8, 12, 25

---

## Slice 5 — Internal review and admin approval

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A Review Publisher that posts the structured internal review message to the Propaganda Workspace, plus a Permissions Guard that ensures only configured Propaganda Admins can approve client-facing output. The review message includes the Brief, Past Quote context, draft Quote, assumptions, and action buttons. Admin actions include Approve, Request Edits, and Send Back for Client Info.

**Acceptance criteria:**
- [ ] When a Quote is drafted, the Review Publisher creates a thread in the configured Propaganda Workspace review channel.
- [ ] The review message includes the Brief, retrieved Past Quotes summary, draft Quote, assumptions, and action buttons: Approve, Request Edits, Send Back for Client Info.
- [ ] Only configured Propaganda Admins or members of an approved Slack user group can trigger approval actions.
- [ ] Non-admin replies in the review thread are treated as comments only.
- [ ] Request Edits triggers Quote regeneration based on admin instructions.
- [ ] Send Back for Client Info moves the Request to `Needs Client Info` and returns the Intake Agent to the client thread.
- [ ] Approve requires the admin to also approve the client-facing next-step message text.
- [ ] All approval actions are recorded in the audit log.
- [ ] Tests verify admin gating, thread creation, and state transitions.

**Blocked by:** Slice 4

**User stories covered:** 9, 10, 11, 24

---

## Slice 6 — Deliver approved next step to client

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A Client Messenger that sends the Propaganda-approved next-step message back to the original client thread. It filters out internal corpus details and admin discussion. Price, timeline, and scope appear only if the admin explicitly included them in the approved client-facing draft. The Request status moves to `Sent to Client` and later `Closed`.

**Acceptance criteria:**
- [ ] After admin approval, the Client Messenger posts the approved next-step message in the original client thread.
- [ ] The message is concise, client-friendly, and includes the agreed path forward.
- [ ] Price, timeline, and scope appear only if the Propaganda Admin explicitly included them in the approved client-facing draft.
- [ ] The message never exposes internal Past Quote details or admin discussion.
- [ ] The Request status moves to `Sent to Client`, then `Closed` after a configurable period or follow-up handling.
- [ ] Tests verify message content filtering and status transitions.

**Blocked by:** Slice 5

**User stories covered:** 6, 7

---

## Slice 7 — Client Memory and install-time Onboarding Scan

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A Memory Agent that runs a lightweight Onboarding Scan when Agency is installed in a Client Workspace. The scan derives a candidate Client identity from Slack workspace metadata, runs a lightweight external company research pass, and stores an initial Client Memory summary with source metadata. The Client record is marked as needing verification so Propaganda Admins can correct it. The Intake Agent can retrieve relevant memory snippets for a thread, and admins can edit or delete memory entries with audit history.

**Acceptance criteria:**
- [ ] On install, the Memory Agent derives a candidate Client identity from Slack workspace metadata.
- [ ] The agent runs a lightweight external company research scan (not a full Slack dump).
- [ ] The scan creates an initial Client Memory summary with source metadata.
- [ ] The Client record is marked as needing verification.
- [ ] During intake, only the top relevant Client Memory snippets are retrieved for the current Request thread.
- [ ] Memory updates happen only from confirmed conversation facts, with source attribution.
- [ ] Propaganda Admins can edit or delete Client Memory entries; changes are logged in audit history.
- [ ] Tests cover retrieval relevance, onboarding scan source tagging, and admin edit/delete audit.

**Blocked by:** Slice 2

**User stories covered:** 5, 13, 15, 16, 17, 20, 21, 22

---

## Slice 8 — Bounded Research Pass

**Type:** AFK — can be implemented and merged without human interaction.

**What to build:** A Research Agent that runs only when the Intake Agent detects unfamiliar tools, trends, competitors, or constraints in a Request. The agent returns structured sourced notes (URL, timestamp, confidence) that improve follow-up questions. Research findings are stored as notes linked to the Request and are not merged into the Brief as client-confirmed facts.

**Acceptance criteria:**
- [ ] The Research Agent accepts a research prompt and a bounded set of topics.
- [ ] It returns structured findings with source URL, timestamp, and confidence level.
- [ ] Findings are stored as sourced notes linked to the Request.
- [ ] Findings are not treated as client-confirmed facts in the Brief.
- [ ] The Intake Agent posts an acknowledgement in the client thread before running a Research Pass.
- [ ] Tests verify that research outputs include sources and that unsupported assumptions are not treated as facts.

**Blocked by:** Slice 3

**User stories covered:** 18, 19
