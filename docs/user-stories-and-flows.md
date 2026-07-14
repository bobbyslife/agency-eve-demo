# Agency — Personas, User Stories & User Flows (Product-Vision / Ideal State)

> **What this document is.** This is the _product-first, ideal-state_ view of Agency: the
> complete set of personas, user stories, and end-to-end flows that a fully-realized
> version of this product would serve. It is deliberately authored from the product
> concept (see `CONTEXT.md` and the intent sections of `PRD.md`), **not** as an inventory
> of what is currently coded. Some of what follows is live today; much is aspirational.
>
> **How to read it.** Personas are tagged **Core** (needed for the product to function as
> conceived) or **Aspirational** (implied by a mature version of the product). User
> stories are grouped by persona and by journey stage, written in canonical form —
> _"As a &lt;persona&gt;, I want &lt;capability&gt; so that &lt;benefit&gt;"_ — and each carries a light
> product-value priority (**P0** must-have, **P1** high-value, **P2** enriching). Flows are
> given as step-by-step narratives plus Mermaid diagrams, including alternate/edge
> branches.
>
> **Terminology.** This document uses the canonical domain language from `CONTEXT.md`:
> Client, Client Workspace, Propaganda Workspace, Request, Brief, Quote, Vendor, Vendor
> Service, Past Quote, Propaganda Admin, Service, Partner, Client Memory, Onboarding Scan,
> Research Pass.
>
> **Companion.** A separate gap analysis maps each persona, story, and flow here to the
> current build, flags what is shipped vs. missing, and surfaces the product
> opportunities implied but not yet realized.

---

## 1. Personas

Agency is a two-sided, human-in-the-loop concierge: a **Client** side that needs creative/
agency work, a **Vendor** side (Propaganda by default, plus optional invited Vendors and
Partners) that quotes and fulfills it, and the **operating agency** (Propaganda) that keeps
control of every client-facing commitment. The AI agents themselves are treated as
first-class actors, because they carry out work and hold trust boundaries.

### 1.1 Client side

#### P1 — Client Requester _(Core)_

- **Definition:** The person in a Client Workspace who mentions Agency to ask for creative/agency work.
- **JTBD:** "When I have a fuzzy need, help me turn it into something a vendor can actually price and deliver — without me leaving Slack or writing a formal spec."
- **Pains:** Doesn't know how to scope work; hates writing briefs; unsure who to ask; gets slow, inconsistent answers; repeats context every time.
- **Success:** A clear Brief confirmed in minutes, and a credible next step (and eventually a Quote) with minimal effort.
- **Trust/permission:** Can start and shape a Request in channels Agency is invited to; sees only their own workspace's Requests and Quotes; never sees internal review, pricing authority, or other Clients' data.

#### P2 — Client Budget/Decision Approver _(Core)_

- **Definition:** The client-side stakeholder (manager, budget owner, procurement) who must approve spend before work proceeds.
- **JTBD:** "Let me sanity-check scope and price, approve or push back, and keep a record — without being dragged into every intake message."
- **Pains:** Surprised by scope creep; commitments made without sign-off; no clean audit trail; looped in too late or too noisily.
- **Success:** Sees the Quote at the decision moment, can approve/decline/counter, and trusts nothing is committed on their behalf without them.
- **Trust/permission:** Elevated within their Client Workspace; can accept a Quote or gate acceptance; can be a required approver on a Request.

#### P3 — Client Workspace Admin / Installer _(Core)_

- **Definition:** The Slack workspace admin who installs Agency and controls where it can operate.
- **JTBD:** "Get Agency working for my team safely — right channels, right permissions, right company identity — and be able to remove it cleanly."
- **Pains:** Security/permission anxiety; fear of broad Slack ingestion; unclear data handling; messy uninstall.
- **Success:** A silent, low-friction install; explicit channel scoping; a correct Client identity; confidence in what Agency can and cannot read.
- **Trust/permission:** Highest authority inside the Client Workspace over install, channel scope, seats, and offboarding; not the same as budget approval.

#### P4 — Client Collaborator / Watcher _(Aspirational)_

- **Definition:** A teammate looped into a Request thread who contributes context or follows along but doesn't own the ask.
- **JTBD:** "Let me add a detail, correct a fact, or stay informed without hijacking the Request."
- **Pains:** Can't contribute cleanly; notification noise; unclear who owns the Request.
- **Success:** Can comment/add context; can subscribe/mute; ownership stays clear.
- **Trust/permission:** Participant in a Request thread; cannot accept Quotes unless also an Approver.

### 1.2 Operating agency (Propaganda) side

#### P5 — Propaganda Admin / Reviewer _(Core)_

- **Definition:** The person in the Propaganda Workspace who reviews a Brief and approves/edits the Quote and the client-facing next step before the Client sees it.
- **JTBD:** "Show me a strong draft, let me fix scope/price/timeline fast, and never let anything reach the Client without my sign-off."
- **Pains:** Manual translation of messy asks; inconsistent quoting; approval bottleneck; fear of a bad number going out; context-switching across Requests.
- **Success:** High-quality drafts needing light edits; fast approve/edit; a clean audit trail; nothing client-facing escapes review.
- **Trust/permission:** The core trust boundary — only configured Admins (or an approved Slack user group) can approve client-facing messages; full visibility into internal review, pricing authority, and Client Memory.

#### P6 — Propaganda Account Manager / Relationship Owner _(Core)_

- **Definition:** The person who owns the ongoing relationship with a given Client across many Requests.
- **JTBD:** "Keep me on top of every ask from my accounts, let me steer tone and commercials, and make sure the client feels personally handled."
- **Pains:** Losing track of active Requests; clients feeling like they talk to a bot; missed follow-ups; no single view of an account's pipeline.
- **Success:** A per-account view of Requests, memory, and Quotes; ability to jump in on any thread; nothing falls through.
- **Trust/permission:** Can view/act on Requests for their accounts; may be a designated approver; can edit Client Memory for their accounts.

#### P7 — Propaganda Leadership _(Core for a mature product, aspirational surface)_

- **Definition:** Agency/studio leadership who need pipeline, revenue, win-rate, and capacity visibility.
- **JTBD:** "Show me the shape of demand and the health of the pipeline so I can forecast, staff, and price."
- **Pains:** No aggregate view; can't forecast; can't see win/loss or cycle time; pricing decisions made blind.
- **Success:** Live pipeline, conversion funnel, quote-value totals, cycle times, win/loss reasons, capacity signals.
- **Trust/permission:** Read-heavy analytics across all Clients; not necessarily an intake/approval actor.

#### P8 — Corpus Curator / Pricing Authority _(Core)_

- **Definition:** The Propaganda role that curates Services and approved Past Quotes so the Quote Agent retrieves trustworthy pricing authority.
- **JTBD:** "Keep the Service catalog and Past Quote library accurate so drafts anchor on real, approved numbers — not guesses."
- **Pains:** Stale or wrong pricing leaking into drafts; unapproved data polluting the corpus; no way to accept/reject agent-suggested additions.
- **Success:** A clean, versioned corpus; only approved entries become authority; agent suggestions reviewable.
- **Trust/permission:** Write access to the quote corpus (Services, Past Quotes); can approve/reject additions; may overlap with Admin.

#### P9 — Propaganda Finance / Billing _(Aspirational)_

- **Definition:** The person responsible for turning an accepted Quote into an invoice, deposit, and payment terms.
- **JTBD:** "When a Quote is accepted, hand me clean commercial terms so I can invoice and collect without re-keying."
- **Pains:** Re-entering scope/price into billing tools; mismatch between the Quote and the invoice; unclear deposit/terms.
- **Success:** Accepted Quote flows into billing with correct amounts, terms, and references; a clean handoff record.
- **Trust/permission:** Sees commercial terms of accepted Quotes; typically no intake/approval role. _(Payment processing is explicitly out of scope in v1; this persona is the boundary Agency hands off to.)_

#### P10 — Propaganda Delivery Lead / Producer _(Aspirational)_

- **Definition:** The person who receives an accepted Quote and stands up the actual project (kickoff, staffing, timeline).
- **JTBD:** "When a Quote is accepted, give me the Brief, scope, assumptions, and client context so I can kick off fast."
- **Pains:** Lost context between sale and delivery; re-discovering scope; assumptions not carried forward.
- **Success:** A clean handoff package (Brief + Quote + Client Memory + assumptions) and a kickoff trigger.
- **Trust/permission:** Reads accepted Requests and their handoff package; not an approval actor.

### 1.3 Vendor / Partner side

#### P11 — Vendor (Quoting Organization) _(Core — Propaganda is the default Vendor)_

- **Definition:** An organization that can provide Quotes for a Brief through Agency. Propaganda is the default "house" Vendor; additional Vendors may be invited to quote.
- **JTBD:** "Send me Briefs that match what I do, let me quote quickly, and win work I'm actually suited for."
- **Pains:** Irrelevant leads; incomplete Briefs; slow, opaque bidding; unclear why they won/lost.
- **Success:** Well-matched Briefs via Vendor Services; a fast path to submit a Quote; clear outcomes.
- **Trust/permission:** Sees only Briefs they're invited/matched to; never sees other Vendors' Quotes or internal Propaganda pricing; cannot reach the Client directly (Propaganda mediates).

#### P12 — Vendor Admin _(Aspirational)_

- **Definition:** The person at a Vendor org who manages the Vendor's profile, Vendor Services, seats, and availability.
- **JTBD:** "Keep my capabilities and availability accurate so I get matched to the right Briefs."
- **Pains:** Miscategorized capabilities; stale availability; no control over who on their team responds.
- **Success:** Accurate Vendor Services and capacity; team seats managed; matching quality improves.
- **Trust/permission:** Admin over their own Vendor org's profile and Services; no cross-vendor visibility.

#### P13 — Partner _(Aspirational — optional and secondary by design)_

- **Definition:** A vetted person, studio, agency, or operator in Propaganda's circle who may be suitable to fulfil a Request. Secondary to Propaganda being hired.
- **JTBD:** "Be considered for work I'm a great fit for, when Propaganda wants to bring me in."
- **Pains:** Being surfaced for poor-fit work; no context; unclear engagement terms.
- **Success:** Surfaced only when relevant, with enough context, at Propaganda's discretion.
- **Trust/permission:** Introduced at Propaganda's initiative only; never auto-introduced to Clients; lowest automated authority. _(Partner marketplace / auto-introductions are explicitly out of scope in v1.)_

### 1.4 System / AI actors _(first-class)_

#### P14 — Intake Agent _(Core)_

- **Definition:** The conversational agent that owns client-facing threads: context gathering, clarifying questions, Brief confirmation, and client handoff.
- **JTBD:** "Turn a messy mention into a confirmed Brief with the fewest, sharpest questions, using memory and research."
- **Pains (failure modes to design against):** Over-asking; hallucinating scope; treating research as client-confirmed fact; losing thread↔Request mapping.
- **Success:** A confirmed Brief the Client agrees with; minimal friction; correct Request lifecycle transitions.
- **Trust/permission:** Reads the mention, thread, a small recent channel window, and relevant Client Memory snippets; cannot make client-facing commitments; cannot ingest the workspace wholesale.

#### P15 — Research Agent _(Core)_

- **Definition:** The agent that runs bounded Research Passes when unfamiliar tools, trends, competitors, or deliverables appear.
- **JTBD:** "Sharpen the questions without slowing simple asks; return sourced notes, never silent Brief edits."
- **Pains:** Scope creep into deep browsing; unsourced claims; slowing trivial requests.
- **Success:** Bounded findings with URL, confidence, timestamp; better questions; never rewrites the Brief as fact.
- **Trust/permission:** External research only, bounded; writes sourced notes, not Brief facts.

#### P16 — Memory Agent _(Core)_

- **Definition:** The agent that runs install-time Onboarding Scans, retrieves relevant Client Memory, and updates memory from confirmed facts.
- **JTBD:** "Give every Request a head start from what we already know, and keep memory accurate and auditable."
- **Pains:** Broad Slack ingestion; unaudited updates; stale/irrelevant snippets distorting Briefs.
- **Success:** Lightweight onboarding memory; relevance-bounded retrieval; source-tagged, auditable updates.
- **Trust/permission:** Reads limited Slack context + external company research at onboarding; updates memory only on confirmed facts; never dumps a workspace.

#### P17 — Quote Agent _(Core)_

- **Definition:** The agent that retrieves Services and Past Quotes and drafts the internal Quote (scope, timeline, price, assumptions) for Propaganda review.
- **JTBD:** "Draft a defensible internal Quote anchored on approved pricing authority, ready for light edits."
- **Pains:** Pricing from thin air; using unapproved corpus data; over-committing.
- **Success:** Drafts composed from retrieved Services + Past Quotes; clearly internal until an Admin approves.
- **Trust/permission:** Reads the quote corpus and Brief; drafts internal-only Quotes; cannot send anything client-facing.

#### P18 — Review Publisher & Client Messenger _(Core — the trust gate)_

- **Definition:** The system components that post the internal review to the Propaganda Workspace, enforce Admin approval, and send only the approved next step (with a link to the hosted Quote page) to the Client thread.
- **JTBD:** "Make sure exactly what the Admin approved — and nothing internal — reaches the Client."
- **Pains:** Leaking internal pricing authority or admin discussion; sending without sign-off.
- **Success:** Admin-gated sends; no internal detail leaks; every send audited.
- **Trust/permission:** The enforcement boundary between internal and client-facing; acts only on approved content.

#### P19 — Audit Logger / Compliance _(Aspirational-leaning-Core)_

- **Definition:** The system actor that records every client-facing send, Quote approval, memory update, and broad data action with source metadata.
- **JTBD:** "Keep a trustworthy, queryable record of who saw/committed/changed what and why."
- **Pains:** Untraceable commitments; disputes with no record; unclear data provenance.
- **Success:** Complete, source-tagged audit history usable for disputes, compliance, and improvement.
- **Trust/permission:** Write-once record keeper; read access gated to Admins/Leadership.

---

## 2. User Stories

Priorities: **P0** = must-have for the product to make sense · **P1** = high product value · **P2** = enriching/mature-state. Stories are grouped by journey stage, and within each stage by persona.

### 2.A Discovery, Install & Onboarding

1. **P0** — As a **Client Workspace Admin**, I want to discover Agency and install it into my Client Workspace with minimal steps so that my team can start asking for work quickly.
2. **P0** — As a **Client Workspace Admin**, I want Agency to install silently and only operate in channels I invite it to so that I control its reach and avoid broad Slack access.
3. **P0** — As a **Client Workspace Admin**, I want to see plainly what Agency can and cannot read so that I can approve it with confidence.
4. **P0** — As a **Propaganda team member**, I want Agency to derive an initial **Client** identity from Slack workspace metadata so that Memory and Requests attach to the right organization.
5. **P0** — As a **Propaganda Admin**, I want to correct a **Client** identity after installation so that the wrong company is never researched or quoted.
6. **P1** — As a **Memory Agent**, I want to run a lightweight **Onboarding Scan** (workspace metadata + external company research) at install time so that the first **Request** already has basic company context, without dumping the workspace.
7. **P1** — As a **Client Requester**, I want to DM Agency during onboarding to add company context conversationally so that my first Request is well-grounded, and I want to not be re-onboarded once it's complete.
8. **P1** — As a **Client Workspace Admin**, I want to designate who counts as a budget/decision **Approver** so that acceptance authority is correct from day one.
9. **P2** — As a **Client Workspace Admin**, I want a short guided "first Request" walkthrough so that my team learns how to use Agency by doing.
10. **P2** — As a **Propaganda Admin**, I want to configure per-Client defaults (tone, review channel, approver group) at onboarding so that intake matches the relationship.

### 2.B Identity, Trust & Permissions Setup

11. **P0** — As a **Propaganda Admin**, I want only configured Admins (or an approved Slack user group) to approve client-facing messages so that approvals are auditable and controlled.
12. **P0** — As a **Client Requester**, I want to only ever see my own workspace's Requests and Quotes so that data is never leaked across Clients.
13. **P1** — As a **Propaganda Admin**, I want to manage the roster of Admins, Account Managers, and Curators so that responsibilities and permissions stay correct as the team changes.
14. **P1** — As a **Vendor Admin**, I want to manage my org's seats and who can respond to Briefs so that only the right people quote on my behalf.
15. **P1** — As a **Client Budget Approver**, I want to be marked as a required approver on high-value Requests so that nothing is accepted without me.
16. **P2** — As **Propaganda Leadership**, I want role-based access to analytics without intake/approval powers so that visibility and control are separated.

### 2.C Request Intake Conversation

17. **P0** — As a **Client Requester**, I want to mention Agency in a channel so that I can ask for help without leaving Slack.
18. **P0** — As a **Client Requester**, I want Agency to reply in a dedicated thread so that the main channel stays uncluttered and one thread maps to one Request.
19. **P0** — As a **Client Requester**, I want Agency to ask focused follow-up questions so that the **Brief** captures what I actually need.
20. **P0** — As an **Intake Agent**, I want one Slack thread to map to one active **Request**, creating a new Request/thread when a separate ask appears, so that context stays clean.
21. **P1** — As a **Client Requester**, I want Agency to remember what my company discussed before so that I don't repeat context.
22. **P1** — As an **Intake Agent**, I want to retrieve only relevant **Client Memory** snippets for the current thread so that older unrelated facts don't distort the Brief.
23. **P1** — As a **Client Collaborator**, I want to add a detail or correction to a Request thread so that the Brief reflects the whole team's input.
24. **P2** — As a **Client Requester**, I want to attach files, links, or examples to a Request so that the Brief is grounded in real references.
25. **P2** — As a **Client Requester**, I want to start a Request by DM (not only channel mention) so that sensitive asks stay private.

### 2.D Clarification & Research

26. **P1** — As an **Intake Agent**, I want to trigger a **Research Pass** only when a Request references unfamiliar tools, trends, competitors, or constraints so that questions are sharp without slowing simple asks.
27. **P1** — As a **Research Agent**, I want to store findings as sourced notes with confidence and URLs so that the Brief never treats external assumptions as client-confirmed facts.
28. **P1** — As a **Client Requester**, I want Agency to ask only what it can't reasonably infer so that intake feels smart, not tedious.
29. **P2** — As a **Propaganda Account Manager**, I want to see the Research Pass notes behind a Brief so that I can judge how grounded the scope is.
30. **P2** — As an **Intake Agent**, I want to detect and gracefully handle out-of-scope or non-project messages so that I don't spin up spurious Requests.

### 2.E Brief Confirmation

31. **P0** — As a **Client Requester**, I want Agency to confirm what it understood before involving Propaganda so that I can correct mistakes early.
32. **P0** — As an **Intake Agent**, I want to confirm the core Brief fields (goal, scope, constraints, timeline signal, budget signal) so that the Brief is complete enough for quoting and matching.
33. **P1** — As a **Client Requester**, I want to edit or reject the confirmed Brief so that it reflects my real intent before anything internal happens.
34. **P1** — As a **Propaganda Account Manager**, I want to see the confirmed Brief before quoting starts so that I can add relationship context.
35. **P2** — As a **Client Requester**, I want a readable summary of my Brief I can share internally so that my own stakeholders are aligned before a Quote.

### 2.F Vendor Matching & Multi-Vendor Quoting

36. **P0** — As a **Vendor**, I want to be matched to a Brief via my **Vendor Services**, with Propaganda as the default "house" Vendor, so that a Brief always gets at least one Quote.
37. **P1** — As a **Propaganda Admin**, I want to invite one or more additional **Vendors** to quote on a Brief so that I can compare options when useful.
38. **P1** — As a **Vendor**, I want to receive a notification with the matched Brief so that I can decide whether to quote.
39. **P1** — As a **Vendor**, I want to submit a Quote (scope, timeline, price, assumptions) against a Brief so that I can compete for the work.
40. **P1** — As a **Propaganda Admin**, I want to see all Vendor Quotes for a Brief side-by-side so that I can choose what to advance to the Client.
41. **P1** — As a **Vendor**, I want to decline or pass on a matched Brief so that I'm not chased for work I can't do.
42. **P2** — As a **Propaganda Admin**, I want the primary goal to remain Propaganda being hired, with Vendors/Partners secondary, so that matching never undermines the house relationship.
43. **P2** — As a **Vendor Admin**, I want match quality to improve as I refine my Vendor Services so that I get better-fit Briefs over time.
44. **P2** — As a **Propaganda Admin**, I want to optionally surface a **Partner** for a Request at my discretion so that I can bring in a vetted operator when Propaganda isn't the best fit — never automatically.

### 2.G Internal Review & Approval

45. **P0** — As a **Propaganda Admin**, I want Agency to draft a **Brief** and **Quote** from the **Service** catalog and **Past Quotes** so that I have a strong starting point for review.
46. **P0** — As a **Propaganda Admin**, I want to review and edit the Quote (scope, timeline, price, assumptions) in the Propaganda Workspace so that I can adjust everything before the Client sees it.
47. **P0** — As a **Propaganda Admin**, I want to approve both the internal Quote and the client-facing next step so that Agency never sends a commitment without my sign-off.
48. **P0** — As a **Propaganda Admin**, I want to preview the exact client-facing message and hosted **Quote page** before I approve so that there are no surprises.
49. **P1** — As a **Propaganda Admin**, I want to send a Request back for more client clarification so that the intake loop reopens cleanly.
50. **P1** — As a **Propaganda Account Manager**, I want to see the status of every active Request so that I know what's waiting on me or the Client.
51. **P1** — As a **Propaganda Admin**, I want to control whether price/timeline appear in the client-facing message so that internal-only detail stays internal by default.
52. **P2** — As a **Propaganda Admin**, I want to leave internal notes on a Quote draft so that reviewers share reasoning without it reaching the Client.
53. **P2** — As a **Propaganda Admin**, I want SLA/aging indicators on Requests awaiting review so that nothing sits too long.

### 2.H Negotiation & Revisions

54. **P1** — As a **Client Requester**, I want to ask questions or push back on a Quote in-thread so that I can negotiate without leaving Slack.
55. **P1** — As a **Propaganda Admin**, I want to produce a revised Quote in response to client feedback so that we can iterate toward acceptance.
56. **P1** — As a **Client Budget Approver**, I want to request scope or price changes before accepting so that the final commitment fits my budget.
57. **P2** — As a **Propaganda Admin**, I want to see the revision history of a Quote so that I understand how we got to the current terms.
58. **P2** — As a **Vendor**, I want to submit a revised Quote when Propaganda relays client feedback so that I stay in contention.

### 2.I Quote Delivery & Client Acceptance

59. **P0** — As a **Client Requester**, I want a clear next-step message after Propaganda has reviewed my Request so that I know what happens next.
60. **P0** — As a **Client Requester**, I want the approved Quote delivered as a hosted, inline **Quote page** (with unfurl/OG metadata) so that I can read it in-context rather than downloading a file.
61. **P0** — As a **Client Requester**, I want Agency to ask for missing information if Propaganda needs more detail so that the Quote is grounded in real requirements.
62. **P1** — As a **Client Budget Approver**, I want to accept, decline, or counter a Quote so that the decision is explicit and recorded.
63. **P1** — As a **Client Requester**, I want to run a command to re-fetch my Quote (page or PDF) with access re-checked server-side so that I can find it again safely.
64. **P1** — As a **Client Requester**, I want to run a command to see my workspace's active Requests and their lifecycle status so that I can track what's in flight.
65. **P2** — As a **Client Requester**, I want a shareable Quote link I can forward to my stakeholders so that internal approval is easy.
66. **P2** — As a **Client Budget Approver**, I want an accepted Quote to be locked and versioned so that the accepted terms can't silently change.

### 2.J Post-Acceptance Handoff (Contract / Kickoff / Work)

67. **P1** — As a **Propaganda Delivery Lead**, I want an accepted Quote to produce a handoff package (Brief + Quote + assumptions + relevant Client Memory) so that I can kick off without re-discovery.
68. **P1** — As a **Propaganda Admin**, I want acceptance to trigger a kickoff next step (e.g., a channel, a kickoff message, a delivery owner) so that momentum isn't lost.
69. **P1** — As **Propaganda Finance**, I want accepted commercial terms handed off cleanly so that I can invoice and collect without re-keying. _(Contracting/payment sit outside Agency in v1; this is the handoff boundary.)_
70. **P2** — As a **Client Requester**, I want to know who my delivery contact is after acceptance so that I have a human owner.
71. **P2** — As a **Propaganda Admin**, I want an accepted Quote to be flagged for contract generation so that legal/commercial steps happen outside Agency but on time.

### 2.K Memory & Context Management

72. **P0** — As a **Memory Agent**, I want to update **Client Memory** only from confirmed conversation facts so that memory stays accurate and auditable.
73. **P1** — As a **Propaganda Admin**, I want to view and edit Client Memory so that I can remove stale or incorrect facts.
74. **P1** — As a **Propaganda Admin**, I want every memory update source-tagged and audited so that I can trace where a fact came from.
75. **P2** — As a **Propaganda Account Manager**, I want Client Memory to carry relationship preferences (tone, key contacts, no-go's) so that intake feels personally handled.
76. **P2** — As a **Client Workspace Admin**, I want to request what Client Memory Agency holds about us so that data handling is transparent.

### 2.L Corpus & Pricing Curation

77. **P0** — As a **Corpus Curator**, I want to curate the **Service** catalog and **Past Quotes** so that the Quote Agent retrieves trustworthy pricing authority.
78. **P0** — As a **Corpus Curator**, I want only approved Quotes to become **Past Quotes** so that rejected drafts never pollute pricing authority.
79. **P1** — As a **Corpus Curator**, I want to review and accept/reject agent-suggested additions to the corpus so that nothing enters authority without human sign-off.
80. **P2** — As a **Corpus Curator**, I want the corpus versioned so that I can see how pricing authority evolved.
81. **P2** — As a **Quote Agent**, I want to suggest a new Service or Past Quote pattern I keep encountering so that curators can formalize recurring work.

### 2.M Notifications, Reminders & SLAs

82. **P1** — As a **Propaganda Admin**, I want to be notified when a Request is waiting on my review so that I don't create a bottleneck.
83. **P1** — As a **Client Requester**, I want to be notified in-thread when my next step is ready so that I don't have to poll.
84. **P1** — As a **Vendor**, I want a reminder if I haven't responded to a matched Brief so that I don't miss the window.
85. **P2** — As a **Propaganda Account Manager**, I want reminders when a Request has stalled on the client side so that I can nudge and keep it alive.
86. **P2** — As a **Propaganda Admin**, I want configurable SLA timers per stage so that aging Requests escalate automatically.

### 2.N Pipeline, Analytics & Reporting

87. **P1** — As a **Propaganda Admin**, I want a pipeline view (gated to the review channel + Admins) of every Client's active Requests so that I can manage the whole board.
88. **P1** — As **Propaganda Leadership**, I want a conversion funnel (Mentioned → Sent → Accepted) with cycle times so that I can forecast and find bottlenecks.
89. **P1** — As **Propaganda Leadership**, I want total and per-Client quoted vs. accepted value so that I can track revenue and win rate.
90. **P2** — As **Propaganda Leadership**, I want win/loss reasons captured at close so that we learn why deals slip.
91. **P2** — As **Propaganda Leadership**, I want demand-by-Service reporting so that I can staff and price to real demand.
92. **P2** — As a **Vendor Admin**, I want my own win-rate and match-quality stats so that I can improve my Vendor Services.

### 2.O Permissions & Audit

93. **P0** — As the **system**, I want to enforce that only configured Propaganda Admins can approve client-facing messages so that approvals are auditable.
94. **P0** — As an **Audit Logger**, I want to record every client-facing send, Quote approval, memory update, and broad data action with source metadata so that there's a trustworthy record.
95. **P1** — As a **Propaganda Admin**, I want to query the audit trail for a Request so that I can resolve questions or disputes.
96. **P2** — As a **Client Workspace Admin**, I want an export of our Requests, Briefs, and Quotes so that we retain our own records.

### 2.P Error, Edge & Abandonment Handling

97. **P0** — As the **system**, I want to track explicit Request statuses in the database so that Eve workflows can resume Slack conversations after crashes or delays.
98. **P1** — As an **Intake Agent**, I want to gracefully handle a Client abandoning a Request mid-intake so that it's parked (not lost) and can resume later.
99. **P1** — As a **Propaganda Admin**, I want a path when **no Vendor is available/willing** so that the Client gets an honest next step instead of silence.
100.  **P1** — As a **Client Requester**, I want a clear message if my Request is declined or out of scope so that I'm not left waiting.
101.  **P1** — As the **system**, I want to handle a Client uninstalling Agency mid-Request so that in-flight work is closed cleanly and data handling is correct.
102.  **P2** — As a **Propaganda Admin**, I want a dispute path when a Client contests a delivered Quote so that we can reconcile with the audit trail.
103.  **P2** — As an **Intake Agent**, I want to detect duplicate/overlapping Requests so that I merge or link rather than fragment context.

### 2.Q Offboarding

104. **P1** — As a **Client Workspace Admin**, I want to uninstall Agency cleanly so that access is revoked and in-flight Requests are resolved or closed.
105. **P1** — As a **Client Workspace Admin**, I want to request deletion/export of our data on offboarding so that data handling meets our policy.
106. **P2** — As a **Propaganda Admin**, I want a Client's Requests archived (not deleted) on offboarding by default so that business history and Past Quotes survive, subject to the Client's data request.
107. **P2** — As a **Vendor Admin**, I want to offboard my Vendor org so that we stop receiving matched Briefs cleanly.

**Total user stories: 107.**

---

## 3. User Flows

Each flow is a step-by-step narrative plus a Mermaid diagram, with alternate/edge branches called out. The canonical Request lifecycle referenced throughout: **Mentioned → Researching → Clarifying → Brief Confirmed → Drafting Quote → Internal Review → Needs Client Info → Approved Next Step → Sent to Client → Closed** (plus acceptance/handoff states in the ideal state).

### 3.a Install & Onboarding

**Narrative.**

1. A **Client Workspace Admin** installs Agency and invites it to specific channels (explicit scoping — no broad ingestion).
2. Agency derives an initial **Client** identity from Slack workspace metadata.
3. The **Memory Agent** runs a lightweight **Onboarding Scan** (metadata + external company research) to seed initial **Client Memory**.
4. Optionally, a **Client Requester** DMs Agency to add company context conversationally; onboarding completes and won't repeat.
5. A **Propaganda Admin** confirms or corrects the Client identity so the wrong company is never researched or quoted.
6. **Edge — wrong identity:** Admin corrects identity; Onboarding Scan is re-scoped to the right company.
7. **Edge — over-broad scan risk:** Scan stays lightweight by design; no workspace dump.

```mermaid
sequenceDiagram
    actor CWA as Client Workspace Admin
    participant AG as Agency
    participant MA as Memory Agent
    actor CR as Client Requester
    actor PA as Propaganda Admin

    CWA->>AG: Install + invite to specific channels
    AG->>AG: Derive Client identity from workspace metadata
    AG->>MA: Trigger Onboarding Scan (lightweight)
    MA->>MA: Metadata + external company research
    MA-->>AG: Seed initial Client Memory (source-tagged)
    opt Conversational onboarding
        CR->>AG: DM company context
        AG->>MA: Update memory (confirmed facts only)
    end
    AG->>PA: Surface derived Client identity for confirmation
    alt Identity correct
        PA-->>AG: Confirm Client
    else Identity wrong
        PA-->>AG: Correct Client identity
        AG->>MA: Re-scope Onboarding Scan
    end
    AG-->>CWA: Onboarding complete (won't re-onboard)
```

### 3.b Request Intake → Brief

**Narrative.**

1. A **Client Requester** mentions Agency in an invited channel.
2. Agency replies in a **dedicated thread**; that thread maps to one **Request** (status **Mentioned**).
3. The **Intake Agent** reads the mention, thread, a small recent channel window, and retrieves relevant **Client Memory**.
4. If the Request references unfamiliar tools/trends/competitors/constraints, the **Research Agent** runs a bounded **Research Pass** (status **Researching**) and returns sourced notes.
5. The Intake Agent asks focused clarifying questions (status **Clarifying**).
6. The Intake Agent confirms the **Brief**; the Client edits/approves (status **Brief Confirmed**).
7. **Edge — separate ask appears:** a new Request/thread is created rather than polluting the current one.
8. **Edge — abandonment:** if the Client goes quiet, the Request is parked and resumable.
9. **Edge — out of scope:** a non-project message doesn't spawn a spurious Request.

```mermaid
stateDiagram-v2
    [*] --> Mentioned: Client mentions Agency
    Mentioned --> Researching: Unfamiliar terms detected
    Mentioned --> Clarifying: No research needed
    Researching --> Clarifying: Sourced notes returned
    Clarifying --> Clarifying: Follow-up Q&A
    Clarifying --> BriefConfirmed: Client confirms Brief
    Clarifying --> Parked: Client goes quiet (abandonment)
    Parked --> Clarifying: Client resumes
    Clarifying --> Closed: Out of scope / withdrawn
    BriefConfirmed --> [*]
```

### 3.c Vendor Matching & Multi-Vendor Quoting

**Narrative.**

1. From a confirmed **Brief**, Agency matches **Vendors** via their **Vendor Services**. **Propaganda is the default "house" Vendor**, so a Brief always gets at least one Quote.
2. A **Propaganda Admin** may invite additional Vendors to quote.
3. Matched Vendors are notified with the Brief; each may quote, decline, or pass.
4. The **Quote Agent** drafts Propaganda's internal Quote from **Services** + **Past Quotes**.
5. All Vendor Quotes plus Propaganda's draft are gathered for internal review.
6. **Edge — no Vendor available/willing:** Propaganda (house Vendor) still provides a Quote, or the Client gets an honest next step; never silence.
7. **Edge — Partner surfaced:** at the Admin's discretion, a vetted **Partner** may be considered — never auto-introduced.

```mermaid
sequenceDiagram
    participant AG as Agency
    participant Match as Matching (Vendor Services)
    participant QA as Quote Agent
    participant HV as Propaganda (house Vendor)
    participant V as Invited Vendor(s)
    actor PA as Propaganda Admin

    AG->>Match: Confirmed Brief
    Match->>HV: Always match house Vendor
    QA->>QA: Draft internal Quote (Services + Past Quotes)
    QA-->>HV: Propaganda draft Quote
    opt Admin invites more Vendors
        PA->>Match: Invite additional Vendors
        Match->>V: Notify with Brief
        alt Vendor quotes
            V-->>AG: Submit Quote
        else Vendor passes
            V-->>AG: Decline / no response (reminder later)
        end
    end
    AG-->>PA: Gather all Quotes for Internal Review
    note over PA: If no Vendor willing, house Vendor covers or honest next step
```

### 3.d Internal Review & Approval

**Narrative.**

1. The **Review Publisher** posts the structured internal review (Brief + Quote draft + Vendor Quotes) to the Propaganda Workspace review channel (status **Internal Review**).
2. A **Propaganda Admin** edits scope/timeline/price/assumptions and decides what (if any) commercials appear client-facing.
3. The Admin previews the exact client-facing message and hosted **Quote page**.
4. The Admin either **approves** (status **Approved Next Step**), **requests more client info** (status **Needs Client Info**, reopening intake), or **rejects/holds**.
5. Only configured Admins (or an approved user group) can approve; every action is audited.
6. **Edge — needs client info:** loops back to the Client thread for clarification, then re-enters review.
7. **Edge — non-admin action:** rejected and logged.

```mermaid
stateDiagram-v2
    [*] --> InternalReview: Review Publisher posts draft
    InternalReview --> NeedsClientInfo: Admin requests clarification
    NeedsClientInfo --> InternalReview: Client provides info
    InternalReview --> InternalReview: Admin edits scope/price/timeline
    InternalReview --> ApprovedNextStep: Admin approves (gated + audited)
    InternalReview --> Closed: Admin rejects / holds
    ApprovedNextStep --> [*]
```

### 3.e Delivery → Client Acceptance / Negotiation

**Narrative.**

1. The **Client Messenger** sends the approved next-step message to the original Client thread, carrying a link to the hosted **Quote page** (generated and hosted before the link is posted). Status **Sent to Client**.
2. The **Client Requester** reads the inline Quote page; a **Client Budget Approver** can **accept**, **decline**, or **counter**.
3. On **accept**, the Quote is locked/versioned and moves toward handoff (status **Accepted**).
4. On **counter/negotiation**, feedback returns to Propaganda for a revised Quote (see 3.f).
5. **Edge — decline:** the Request is closed with a recorded reason.
6. **Edge — re-fetch:** the Client can re-run a command to retrieve the Quote (page or PDF), access re-checked server-side.

```mermaid
sequenceDiagram
    participant CM as Client Messenger
    actor CR as Client Requester
    actor CBA as Client Budget Approver
    participant AG as Agency
    actor PA as Propaganda Admin

    CM->>CR: Approved next step + hosted Quote page link
    CR->>CBA: Share Quote for decision
    alt Accept
        CBA-->>AG: Accept
        AG->>AG: Lock + version Quote (Accepted)
        AG->>PA: Trigger handoff
    else Counter / negotiate
        CBA-->>AG: Request changes
        AG->>PA: Relay feedback (revision loop)
    else Decline
        CBA-->>AG: Decline (reason recorded)
        AG->>AG: Close Request
    end
    opt Re-fetch
        CR->>AG: /quote
        AG-->>CR: Re-check access, return page/PDF
    end
```

### 3.f Revision / Reopen Loop

**Narrative.**

1. Client feedback (from negotiation or an Admin's "needs client info") reopens the Request.
2. If the Brief changed, the **Intake Agent** re-confirms the delta; if pricing changed, the **Quote Agent** drafts a revised Quote; invited Vendors may re-quote.
3. The revised Quote re-enters **Internal Review**; the revision history is preserved.
4. Admin approves the revision, which is re-sent to the Client.
5. **Edge — repeated churn:** revision history/versioning keeps every iteration auditable.

```mermaid
stateDiagram-v2
    [*] --> Reopened: Client feedback / needs info
    Reopened --> Clarifying: Brief delta needed
    Clarifying --> DraftingQuote: Brief re-confirmed
    Reopened --> DraftingQuote: Price/scope change only
    DraftingQuote --> InternalReview: Revised Quote drafted
    InternalReview --> ApprovedNextStep: Admin approves revision
    ApprovedNextStep --> SentToClient: Re-sent to Client
    SentToClient --> [*]
```

### 3.g Post-Acceptance Handoff to Actual Work

**Narrative.**

1. On acceptance, Agency assembles a **handoff package**: confirmed Brief, accepted Quote (scope/timeline/price/assumptions), and relevant Client Memory.
2. A **Propaganda Delivery Lead** receives the package and a kickoff trigger (channel, kickoff message, delivery owner).
3. **Propaganda Finance** receives clean commercial terms to invoice/collect (payment/contracting live outside Agency in v1).
4. The accepted Quote becomes a **Past Quote** (only approved/accepted Quotes do), improving future pricing authority.
5. The Client is told who their delivery contact is.
6. **Edge — contract required:** the accepted Quote is flagged for contract generation handled outside Agency.

```mermaid
sequenceDiagram
    participant AG as Agency
    participant DL as Delivery Lead
    participant FIN as Finance
    participant CUR as Corpus Curator
    actor CR as Client Requester

    AG->>AG: Assemble handoff package (Brief + Quote + Memory)
    AG->>DL: Kickoff trigger + package
    AG->>FIN: Clean commercial terms (invoice/collect outside Agency)
    AG->>CUR: Accepted Quote -> Past Quote (pricing authority)
    DL-->>CR: Introduce delivery contact + kickoff
    note over FIN: Contract/payment handled outside Agency (v1)
```

### 3.h Memory / Corpus Curation

**Narrative.**

1. **Client Memory** updates only from confirmed conversation facts, each source-tagged and audited; a **Propaganda Admin** can view/edit/remove stale facts.
2. Retrieval is relevance-bounded — only top snippets for the current thread are used.
3. **Corpus:** a **Corpus Curator** curates **Services** and **Past Quotes**; agents may _suggest_ additions, but nothing enters pricing authority until approved.
4. Only approved/accepted Quotes become **Past Quotes**; rejected drafts stay attached to the Request for audit only.
5. **Edge — agent suggestion:** the Quote Agent proposes a recurring pattern; the Curator accepts or rejects.

```mermaid
stateDiagram-v2
    state "Client Memory" as Mem {
        [*] --> Proposed: Confirmed fact detected
        Proposed --> Stored: Source-tagged + audited
        Stored --> Edited: Admin edits/removes
        Stored --> Retrieved: Relevance-bounded retrieval
    }
    state "Quote Corpus" as Corpus {
        [*] --> Suggested: Agent suggests Service/Past Quote
        Suggested --> Approved: Curator approves
        Suggested --> Rejected: Curator rejects
        Approved --> Authority: Usable pricing authority
    }
```

### 3.i Golden Path (All Personas, End to End)

**Narrative.** The full lifecycle from install to accepted work, spanning every core persona.

1. **Client Workspace Admin** installs Agency; **Memory Agent** runs the Onboarding Scan; **Propaganda Admin** confirms Client identity.
2. **Client Requester** mentions Agency; **Intake Agent** threads the Request, retrieves Client Memory, runs a **Research Pass** if needed, and confirms the **Brief**.
3. Matching selects Propaganda (house **Vendor**) and optionally invited **Vendors**; **Quote Agent** drafts the internal Quote from **Services** + **Past Quotes**.
4. **Review Publisher** posts to the Propaganda Workspace; **Propaganda Admin** edits and approves (audited, gated).
5. **Client Messenger** sends the approved next step + hosted **Quote page**; **Client Budget Approver** accepts.
6. Handoff to **Delivery Lead** and **Finance**; accepted Quote becomes a **Past Quote**.
7. **Leadership** sees it move through the pipeline funnel; **Audit Logger** has recorded every commitment and change.

```mermaid
sequenceDiagram
    actor CWA as Client WS Admin
    actor CR as Client Requester
    actor CBA as Budget Approver
    participant IA as Intake Agent
    participant RA as Research Agent
    participant MA as Memory Agent
    participant QA as Quote Agent
    participant RP as Review Publisher
    actor PA as Propaganda Admin
    participant CM as Client Messenger
    participant DL as Delivery Lead
    participant AL as Audit Logger

    CWA->>MA: Install + Onboarding Scan
    PA-->>MA: Confirm Client identity
    CR->>IA: Mention Agency (Request)
    IA->>MA: Retrieve Client Memory
    IA->>RA: Research Pass (if unfamiliar terms)
    RA-->>IA: Sourced notes
    IA-->>CR: Confirm Brief
    IA->>QA: Brief confirmed -> draft Quote
    QA-->>RP: Internal Quote (Services + Past Quotes)
    RP->>PA: Internal Review
    PA-->>RP: Edit + Approve (gated)
    RP->>AL: Log approval
    RP->>CM: Approved next step
    CM->>CR: Next step + hosted Quote page
    CR->>CBA: Share for decision
    CBA-->>CM: Accept
    CM->>AL: Log client-facing send + acceptance
    CM->>DL: Handoff package + kickoff
    DL-->>CR: Delivery contact + kickoff
```

### 3.j Edge & Exception Flows (Consolidated)

**Narrative — the branches a mature product must handle gracefully.**

- **Abandonment:** Client goes quiet mid-intake → Request parked, resumable; durable status in DB survives crashes.
- **No Vendor available/willing:** house Vendor covers, or the Client receives an honest next step — never silence.
- **Missing info:** Admin routes to **Needs Client Info** → intake reopens → back to review.
- **Rejection / out of scope:** Client gets a clear declined/out-of-scope message; Request closed with reason.
- **Dispute:** Client contests a delivered Quote → reconcile against the audit trail and Quote version history.
- **Uninstall mid-Request:** access revoked; in-flight Requests closed cleanly; data export/deletion honored.

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Parked: Abandonment (resumable)
    Parked --> Active: Client resumes
    Active --> NoVendor: No Vendor willing
    NoVendor --> Active: House Vendor covers
    NoVendor --> Closed: Honest cannot-help next step
    Active --> NeedsClientInfo: Missing info
    NeedsClientInfo --> Active: Info provided
    Active --> Declined: Out of scope / rejected
    Active --> Disputed: Client contests Quote
    Disputed --> Active: Reconciled via audit trail
    Active --> Offboarded: Uninstall mid-Request
    Declined --> Closed
    Offboarded --> Closed
    Closed --> [*]
```

---

_End of product-vision document. See the companion gap analysis for how these personas, stories, and flows map to the current build._

---

## 4. Implementation status and known gaps

This section complements the product-vision view above with the current build state. It is derived from a codebase gap audit (`.omo/session-work/usf-gap-report.md`) and the vendor-quote notification plan (`docs/plans/vendor-quote-notification-flow.md`).

### 4.1 How to read this section

| Status                              | Meaning                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Implemented**                     | Live in `src/` today.                                                                             |
| **Implemented (code-only surface)** | Live in code but not originally storied in `PRD.md` or the vendor PRD; surfaced by the gap audit. |
| **Planned**                         | Documented in an implementation plan but not yet the active path in the codebase.                 |
| **Out of MVP scope**                | Part of the ideal-state vision, deliberately deferred.                                            |

### 4.2 Architecture decision: Admin is the only Vendor in the MVP

This is recorded as [ADR-0008](./adr/0008-admin-is-the-only-vendor-in-mvp.md). In short: Propaganda is the house Vendor, `src/quote/trigger.ts` hard-codes a single Quote against it, and the multi-Vendor marketplace is deferred. The generic `vendors` / `vendorServices` / `services` schema remains so the marketplace can be added without a migration.

### 4.3 Code-only behaviors surfaced by the gap audit

The following behaviors are implemented but were not expressed as stories in the original PRDs. They are included here so the product vision and the codebase stay aligned.

### GAP-01 — Public interactive Quote page with social preview

> As a Client user, I want to open a branded, mobile-friendly Quote page where I can compare pricing tiers and book a call, so that I can evaluate the proposal without leaving my browser.

- **Given** an approved Quote exists, **when** the Client Messenger includes its public link in the client thread, **then** the generated page renders scope, selectable tiers, and a booking CTA.
- **Given** the page link is shared in Slack, **when** Slack unfurls it, **then** an OG image is served so the preview looks branded.

Files: `agent/channels/web.ts`, `src/quote/page/{serve,render,generate,og}.ts`

### GAP-02 — `/quote` slash command

> As a Client user, I want to type `/quote` to see my active Quotes with links to their public pages, so that I can revisit proposals without scrolling through threads.

- **Given** a user types `/quote`, **when** the server resolves their workspace, **then** it returns an ephemeral list of that workspace's Quotes.
- **Given** the caller is a Propaganda Admin in the review channel, **when** the command runs, **then** it returns Quotes across all Clients.

Files: `src/handlers/quote-command.ts`, `src/slack/quote-formatter.ts`

### GAP-03 — `/requests` slash command

> As a Client user, I want to type `/requests` to see the status of my open Requests, so that I know where each one stands without asking.

- **Given** a workspace member types `/requests`, **when** the server resolves their workspace, **then** it returns an ephemeral list of non-terminal Requests with friendly status labels.

Files: `src/handlers/requests-command.ts`, `src/slack/request-status-formatter.ts`

### GAP-04 — `/pipeline` slash command

> As a Propaganda Admin, I want to type `/pipeline` in the review channel to see all active Requests across Clients with their lifecycle statuses, so that I can triage the queue quickly.

- **Given** a Propaganda Admin types `/pipeline` in the configured review channel, **when** the command runs, **then** it returns an ephemeral list of all active Requests with literal lifecycle statuses.

Files: `src/handlers/pipeline-command.ts`, `src/slack/pipeline-formatter.ts`

### GAP-05 — DM and thread onboarding conversation

> As the person who installed Agency, I want to answer a few onboarding questions in a DM or thread so that Agency remembers basic facts about my company before I create my first Request.

- **Given** onboarding is not yet complete, **when** a user DMs Agency or mentions it in a channel/thread, **then** the Onboarding Subagent responds instead of creating a Request.
- **Given** the Onboarding Subagent is active, **when** it has collected up to three facts, **then** it records them as Client Memory and marks onboarding complete.

Files: `src/handlers/{direct-message,mention,thread-reply}.ts`, `src/clients/onboarding.ts`, `agent/subagents/onboarding/instructions.md`

### GAP-06 — Admin Client Memory REST API

> As a Propaganda Admin, I want to call admin API endpoints to list, edit, and delete Client Memory entries, so that I can remove stale facts and keep what Agency remembers accurate.

- **Given** an admin calls the memory endpoints with an `x-agency-actor` header, **when** they list, get, update, or delete an entry, **then** the action succeeds and is audited.
- **Given** a memory entry's content is edited, **when** the update is saved, **then** its embedding is regenerated.

Files: `src/admin/memory.ts`, `src/memory/store.ts`

### GAP-07 — Admin corpus and suggestion-review REST API

> As a Propaganda Admin, I want to review and approve or reject agent-submitted corpus suggestions through admin API endpoints, so that only verified Services and Past Quotes influence future Quotes.

- **Given** an admin calls the corpus endpoints, **when** they create/update/deactivate a Service or Past Quote or approve/reject a suggestion, **then** the change persists and its embedding is regenerated.

Files: `src/corpus/admin.ts`, `src/corpus/manager.ts`

### GAP-08 — Client Response Agent for post-delivery follow-up

> As a Client user, I want to ask follow-up questions after receiving my Quote and be routed back to intake if my needs change, so that the thread stays useful without exposing internal Quote details.

- **Given** a Request is in `SentToClient` status, **when** the Client user replies in the thread, **then** the Client Response Agent answers using only the approved client-facing message as context.
- **Given** the reply implies a scope change, **when** the agent detects it, **then** it hands off to the Intake Agent and transitions the Request to `NeedsClientInfo`.

Files: `src/agents/client-response-agent/index.ts`, `src/client-messenger/followup.ts`

### GAP-09 — Slack single-stream ingest, echo suppression, and deduplication

> As the system, I want to ingest Slack events through a single message stream while dropping bot echoes and unsupported subtypes, so that Agency responds exactly once to real user messages.

- **Given** a Slack message event arrives, **when** the router inspects it, **then** bot-authored messages and unsupported subtypes are dropped.
- **Given** an event passes filtering, **when** it is processed, **then** it is claimed exactly once by `event_id` so retries do not duplicate work.

Files: `src/slack/{router,events,event-dedup,oauth}.ts`

### 4.4 System-actor stories

The original PRD expresses some requirements as system/agent actors. The following stories make those actors explicit and tie them to concrete code boundaries.

This section documents the automated actors that execute the Agency workflow.
These are not human personas; they are the bots, agents, subagents, and
control-plane services that move a Request from first Slack mention to a
Propaganda-reviewed Quote delivered back to the Client.

---

## Agency bot

**Role:** Slack-facing boundary that ingests the single `message.*` event
stream, suppresses bot echoes and unsupported subtypes, resolves
workspace/thread identity, and emits the domain events used by every other
actor.

### Story SA-01 — Single-stream ingest with echo and subtype suppression

As the Agency bot, I want to ingest Slack events through a single `message.*`
stream while dropping bot-authored echoes and unsupported subtypes, so that
Agency responds exactly once to real user messages.

- **Given** a Slack `event_callback` payload arrives at the HTTP handler
- **When** the message has a `bot_id`, an unsupported subtype, or is an empty
  `assistant_app_thread` root
- **Then** the router returns an `ignored` outcome, logs it quietly, and no
  domain event is emitted

### Story SA-02 — Mention detection in single-stream mode

As the Agency bot, I want to detect mentions by matching the installed bot
user id in single-stream mode, so that channel mentions and thread replies are
routed correctly without relying on `app_mention` events.

- **Given** the self-owned app path is configured with `botUserId`
- **When** a channel message contains `<@botUserId>`
- **Then** the router emits a `slack.mention` domain event anchored to the
  message thread

### Story SA-03 — Consistent thread anchoring for DMs and assistant panes

As the Agency bot, I want to anchor DMs on the DM channel and assistant-pane
threads on their thread root, so that each conversation maps to one Request.

- **Given** a `message.*` event with `channel_type: im` or subtype
  `assistant_app_thread`
- **When** the event is parsed
- **Then** the emitted `threadId` is derived consistently: the DM channel id
  for plain DMs, the explicit `thread_ts` for assistant-pane threads, and the
  message `ts` for normal channel threads

**Flow fragment:**

```
Trigger: Slack Events API delivers `event_callback`
Action:  parseSlackEvent / interpretSlackEvent validates, filters, derives kind and threadId
Handoff: SlackDomainEvent → Slack Event Handler → Intake Agent, Onboarding Subagent, or Client Response Agent
```

**Edge branch:** Missing `team`, `channel`, `ts`, or `user` produces an
`unparseable` outcome and is logged at warning level so real delivery problems
are not masked by routine bot-echo noise.

---

## Intake Agent

**Role:** Carries a client thread from first mention through to a confirmed
Brief by asking clarifying questions, running silent Research Passes, and
confirming the Brief before Propaganda is involved.

### Story SA-04 — Context rebuild per turn

As the Intake Agent, I want to rebuild context from Slack history and relevant
Client Memory each turn, so that every reply is grounded in the current
Request.

- **Given** a `slack.mention` or `slack.thread.reply` arrives for a Request in
  `Mentioned`, `Clarifying`, `Researching`, or `NeedsClientInfo`
- **When** `runIntake` executes
- **Then** `buildContext` reads the mention message, thread history, a small
  recent channel window, and top Client Memory snippets scoped to the Client

### Story SA-05 — Focused follow-up questions until the Brief is complete

As the Intake Agent, I want to ask focused follow-up questions until all
required Brief fields are collected, so that the Brief captures what the
Client actually needs.

- **Given** a partial Brief has unresolved lean intake fields
- **When** `generateQuestion` runs
- **Then** the agent posts one clarifying question to the thread and persists
  the updated partial Brief in the Request context

### Story SA-06 — Silent Research Pass during clarification

As the Intake Agent, I want to run a silent Research Pass when unfamiliar
tools, trends, competitors, or constraints appear, so that follow-up questions
are sharp without slowing down simple asks.

- **Given** the next question requires external context and `researchTopics`
  is non-empty
- **When** `askAfterResearch` runs
- **Then** the Request transitions to `Researching` and back to `Clarifying`,
  the Research Pass executes, and only the final follow-up question is posted
  to the Client

**Edge branch:** If the Research Pass fails (Eve backend unreachable, search
source unconfigured, timeout), the agent logs the failure, continues with no
notes, and still asks the question so the conversation does not dead-end.

### Story SA-07 — Brief confirmation and handoff to Quote Agent

As the Intake Agent, I want to confirm the Brief with the Client before
involving Propaganda, so that mistakes are corrected early.

- **Given** all required Brief fields are resolved
- **When** the Client approves the summary
- **Then** the Brief is persisted, the Request transitions to
  `BriefConfirmed`, the confirmation is posted to the thread, and quote
  drafting is triggered best-effort

**Edge branch:** If the Client does not confirm the summary, the pending
summary is kept and the Request remains in `Clarifying` for the next reply.

**Edge branch:** If quote drafting or the admin handoff fails after
confirmation, the error is logged and the Request stays at `BriefConfirmed`
for an admin or retry to pick up.

**Flow fragment:**

```
Trigger: SlackDomainEvent for an intake-eligible Request
Action:  buildContext → generateQuestion / askAfterResearch / generateSummary → sendThreadReply → updateRequestContext
Handoff: Client confirms → saveConfirmedBrief → transition(BriefConfirmed) → onBriefConfirmed → Quote Agent
```

---

## Research Agent

**Role:** Runs bounded external research for a list of topics, scores the
findings, stores sourced Research Notes linked to the Request, and records an
audit entry. Research Notes are never merged into the Brief.

### Story SA-08 — Bounded Research Pass per topic list

As the Research Agent, I want to run a bounded Research Pass only for the
requested topics, so that external assumptions are gathered without becoming
client-confirmed facts.

- **Given** a non-empty list of `ResearchTopic` objects for a Request
- **When** `runResearchPass` executes
- **Then** each topic is searched, findings are scored, and stored Research
  Notes are returned

### Story SA-09 — Sourced Research Notes with confidence

As the Research Agent, I want to store findings as sourced Research Notes with
confidence and URLs, so that the Intake Agent can reference them without
merging them into the Brief.

- **Given** raw search results for a topic
- **When** `scoreFinding` completes
- **Then** notes are persisted with `requestId`, `topic`, `finding`, optional
  `url`, and `confidence`

### Story SA-10 — Input validation and audit

As the Research Agent, I want to validate that each topic has a non-empty name
and query, so that research failures are caught early.

- **Given** an empty topic list or a topic with empty `topic`/`query`
- **When** `runResearchPass` is called
- **Then** a `ValidationError` is thrown before any external call is made

**Flow fragment:**

```
Trigger: Intake Agent calls runResearchPass(requestId, topics)
Action:  validate topics → search each topic → scoreFinding → saveNotes → log("research.pass.completed")
Handoff: ResearchNote[] → Intake Agent → next clarifying question
```

---

## Memory Agent

**Role:** Handles install-time Onboarding Scans, relevance-bounded Client
Memory retrieval, and memory updates sourced from confirmed conversation
facts.

### Story SA-11 — Lightweight Onboarding Scan at install

As the Memory Agent, I want to run a lightweight Onboarding Scan at install
time from Slack workspace metadata and external research, so that the first
Request already has basic company context.

- **Given** a new Client Workspace install event
- **When** `runOnboardingScan` executes
- **Then** a candidate Client is created, workspace metadata is stored as
  Client Memory, external company research is added, and the result is audited

**Edge branch:** If the workspace already exists, the scan is idempotent: it
returns the existing Client, workspace, and memory ids without duplicating
memory.

### Story SA-12 — Relevance-bounded memory retrieval

As the Memory Agent, I want to retrieve only the most relevant Client Memory
snippets for the current thread, so that older unrelated facts do not distort
Brief.

- **Given** a `clientId` and a query derived from the thread context
- **When** `getRelevantMemory` is called
- **Then** it returns cosine-similarity-ranked `MemorySnippet` objects scoped
  to exactly that Client, limited to the requested count

### Story SA-13 — Memory updates from confirmed facts

As the Memory Agent, I want to update Client Memory only from confirmed
conversation facts, so that memory stays accurate and auditable.

- **Given** a confirmed fact and source attribution from intake or onboarding
- **When** `saveMemory` is called
- **Then** the content is stored with `clientId`, `source`, optional
  `sourceUrl`, and a generated embedding

**Flow fragment:**

```
Trigger: Install event or confirmed intake fact
Action:  runOnboardingScan / saveMemory → generateEmbedding → persist clientMemory row → log activity
Handoff: MemorySnippet[] → Intake Agent context; individual memory rows → admin memory API
```

---

## Quote Agent

**Role:** Retrieves Services and Past Quotes and drafts an internal Quote for
Propaganda Admin review.

### Story SA-14 — Quote drafting from confirmed Brief

As the Quote Agent, I want to draft a Quote from the confirmed Brief and the
curated corpus, so that the Propaganda Admin has a starting point for review.

- **Given** a Request at `BriefConfirmed`
- **When** `runQuoteDrafting` executes
- **Then** the Request moves to `DraftingQuote`, a Quote with scope,
  timeline, price, tiers, assumptions, and uncertainty is drafted and saved,
  the Request moves to `InternalReview`, and the Review Publisher is invoked

### Story SA-15 — Internal assumptions stay internal

As the Quote Agent, I want to keep internal assumptions and uncertainty out
of client-facing tiers, so that the Client sees only work and price.

- **Given** a drafted Quote
- **When** tiers are generated
- **Then** `tiers` contain only `name`, `summary`, `deliverables`, `price`,
  and `timeline`, while `assumptions` and `uncertainty` remain on the internal
  Quote

### Story SA-16 — House Vendor seeding

As the Quote Agent, I want to seed the house Vendor before drafting, so that
every Quote is linked to a valid Vendor record.

- **Given** any `BriefConfirmed` Request
- **When** drafting starts
- **Then** `ensureHouseVendor` resolves or creates the Propaganda house Vendor
  and its id is used for the Quote

**Flow fragment:**

```
Trigger: onBriefConfirmed hook fires after Brief confirmation
Action:  transition(DraftingQuote) → ensureHouseVendor → runQuoteDraft → saveQuote → transition(InternalReview) → publishReview
Handoff: saved Quote + brief → Review Publisher → Propaganda Workspace review thread
```

---

## Client Response Agent

**Role:** Handles bounded follow-up replies after the approved Quote is sent
to the Client, referencing only the approved delivery message and handing off
to the Intake Agent when the Client implies a scope change.

### Story SA-17 — Bounded post-delivery Q&A

As the Client Response Agent, I want to answer post-delivery follow-up
questions using only the approved client-facing message as context, so that
internal Quote details are never exposed.

- **Given** a Client reply in a thread whose Request is `SentToClient`
- **When** the follow-up handler routes the reply to the Client Response Agent
- **Then** it composes a canned response based on the approved delivery
  message, not the internal Quote

### Story SA-18 — Scope-change handoff back to Intake Agent

As the Client Response Agent, I want to detect scope-change keywords in
follow-ups and hand the conversation back to the Intake Agent, so that new
requirements are captured cleanly.

- **Given** a Client reply contains scope-change language
- **When** the agent processes it
- **Then** it signals a change, the Request transitions to `NeedsClientInfo`,
  and the Intake Agent takes over the next turn

**Flow fragment:**

```
Trigger: slack.thread.reply on a SentToClient Request
Action:  follow-up router → Client Response Agent → detect scope-change keywords → canned response or handoff signal
Handoff: scope change detected → transition(NeedsClientInfo) → Intake Agent; otherwise → sendThreadReply and stay SentToClient
```

---

## Onboarding Subagent

**Role:** Conversational subagent that collects up to three company-context
facts before a Client completes onboarding and hands off to normal
`@Agency` channel mentions.

### Story SA-19 — Pre-onboarding routing

As the Onboarding Subagent, I want to respond to DMs, mentions, and thread
replies before onboarding is complete, so that the installer can provide
company context naturally.

- **Given** a DM, mention, or thread reply arrives for a workspace where
  `onboardingCompleted` is false
- **When** the Slack event handler routes the event
- **Then** the Onboarding Subagent handles the turn instead of the Intake Agent

### Story SA-20 — Collect up to three onboarding facts

As the Onboarding Subagent, I want to ask up to three company-context
questions and record answers as Client Memory, so that Agency remembers basic
facts before the first Request.

- **Given** an onboarding conversation is in progress
- **When** the subagent gathers answers
- **Then** it saves up to three facts via the Memory Agent and marks the
  Client's onboarding as completed

### Story SA-21 — Hand off to channel mentions

As the Onboarding Subagent, I want to explain Agency's capabilities and hand
off to normal `@Agency` channel mentions, so that the Client knows how to
create their first Request.

- **Given** onboarding facts are collected
- **When** the subagent finishes
- **Then** it sets `onboardingCompleted` to true and tells the user to mention
  Agency in an invited channel

**Flow fragment:**

```
Trigger: slack.direct_message / slack.mention / slack.thread.reply with onboardingCompleted=false
Action:  Onboarding Subagent → up to 3 Q&A turns → saveMemory for each fact → set onboardingCompleted=true
Handoff: normal @Agency channel mention → Intake Agent creates first Request
```

---

## Review Publisher

**Role:** Posts the structured internal review message to the Propaganda
Workspace when a Quote is drafted and stores the mapping between the review
thread and the Request.

### Story SA-22 — Publish internal review thread

As the Review Publisher, I want to publish a structured internal review
message with the Brief and Quote to the Propaganda Workspace, so that the
Propaganda Admin can review and approve.

- **Given** a Request at `InternalReview` with at least one drafted Quote
- **When** `publishReview` runs
- **Then** it sends formatted review blocks and saves the review thread
  coordinates (`channelId`, `threadId`, `messageId`) for later action routing

### Story SA-23 — Pre-warm the client-facing quote page

As the Review Publisher, I want to pre-generate and host the client-facing
quote page before posting the review, so that the admin's first click loads
instantly.

- **Given** a drafted Quote exists
- **When** the review message is built
- **Then** `warmQuotePage` runs best-effort before `sendReviewMessage`; a
  generation failure is logged and the route still serves a fallback

### Story SA-24 — Include corpus context and identities

As the Review Publisher, I want to include corpus context and
requester/Client names in the review message, so that the Propaganda Admin has
full context.

- **Given** a Brief
- **When** formatting review blocks
- **Then** `retrieveCorpus`, `resolveClientName`, and `resolveRequester` are
  called in parallel and included in the review message

**Flow fragment:**

```
Trigger: Quote Agent calls publishReview({ requestId, brief })
Action:  getQuotesForRequest → warmQuotePage(best-effort) → retrieveCorpus + resolveClientName + resolveRequester → formatReviewBlocks → sendReviewMessage → saveReviewThread
Handoff: Propaganda Admin actions (approve / request edits) → Review action handlers → Lifecycle Manager
```

---

## Client Messenger

**Role:** Sends the approved client-facing next-step message to the original
Client thread after a Quote is approved; never exposes internal Quote details.

### Story SA-25 — Deliver approved next-step message

As the Client Messenger, I want to deliver the approved next-step message with
a link to the hosted quote page, so that the Client receives a polished
handover.

- **Given** a Request at `ApprovedNextStep`
- **When** `deliverApprovedMessage` runs
- **Then** the quote page is generated and hosted, the standard message with
  the quote page link is posted to the original thread, the Quote is marked
  sent, and the Request transitions to `SentToClient`

### Story SA-26 — Abort delivery on page generation failure

As the Client Messenger, I want to abort delivery if the quote page cannot be
generated or hosted, so that the Client never receives a link to a not-ready
page.

- **Given** `ensureQuotePageReady` throws
- **When** delivery is attempted
- **Then** no message is posted, the Request stays at `ApprovedNextStep`, and
  the failure is logged for admin retry

### Story SA-27 — Post with the Client Workspace install token

As the Client Messenger, I want to use the Client Workspace's install token
when posting, so that the message lands as the correct bot identity.

- **Given** a workspace with an install token on record
- **When** posting
- **Then** it uses that workspace's bot token, falling back to the env token
  only for legacy/local transport

**Flow fragment:**

```
Trigger: Propaganda Admin approves Quote and client-facing next step
Action:  validate ApprovedNextStep → load latest Quote → ensureQuotePageReady → buildClientApprovalMessage → postMessage(original thread) → markQuoteSent → transition(SentToClient) → log
Handoff: SentToClient thread replies → Client Response Agent / Intake Agent
```

---

## System actor

**Role:** Enforces Request lifecycle transitions, durable event
deduplication, audit logging, and admin approval gates so that workflows are
safe, resumable, and auditable.

### Story SA-28 — Guard lifecycle transitions

As the System actor, I want to enforce valid Request lifecycle transitions and
reject invalid ones, so that status changes are always auditable and safe.

- **Given** a `TransitionInput` with `from`, `to`, and `requestId`
- **When** `transition` is called
- **Then** it validates the transition against `ALLOWED_TRANSITIONS`, verifies
  the Request's current status matches `from`, updates the status, and writes
  an audit entry

**Edge branch:** If the transition is not in `ALLOWED_TRANSITIONS` or the
current status does not match `from`, an `InvalidStateTransitionError` is
thrown and no status change or audit entry is written.

### Story SA-29 — At-most-once Slack event processing

As the System actor, I want to claim each Slack `event_id` exactly once, so
that retries and concurrent cold-start instances never process the same event
twice.

- **Given** an `event_id` from a Slack event callback
- **When** `claimEvent` is called
- **Then** the first call returns `true` and every retry or concurrent
  duplicate returns `false`

**Edge branch:** A duplicate `event_id` loses the unique insert race and is
dropped.

### Story SA-30 — Comprehensive audit logging

As the System actor, I want to record every client-facing send, Quote
approval, memory update, and broad data action with source metadata, so that
decisions are auditable.

- **Given** any domain action
- **When** `log` is called with actor, action, targetType, targetId, and
  metadata
- **Then** an entry is written to `request_activity` and linked to the
  Request timeline when `targetType` is `"request"`

### Story SA-31 — Idempotent lifecycle transitions

As the System actor, I want to allow re-applying a transition to the same
status as a no-op, so that idempotent workflow steps do not corrupt history.

- **Given** a transition where `from === to` and the Request is already in
  that status
- **When** `transition` is called
- **Then** it returns without writing a duplicate audit entry

**Flow fragment:**

```
Trigger: Any actor requests a status change or an event arrives
Action:  isValidTransition → claimEvent (for Slack events) → updateStatus → logActivity
Handoff: persisted Request + audit trail → resumable Eve workflows and admin visibility
```

---

## Out of scope

The following capabilities are intentionally excluded from the system-actor
flows above, consistent with the PRD Out of Scope section and the gaps
identified in the source review:

- **Partner marketplace or automatic Partner introductions.** Partners are
  optional and secondary to Propaganda being hired.
- **Client self-serve memory dashboard.** Client Memory is read by agents and
  editable only by Propaganda Admins through admin APIs.
- **Full web dashboard for Request or corpus management.** Only minimal admin
  REST endpoints and Slack slash commands are implemented.
- **Legal, contract, or payment processing.** Quotes are estimates, not
  binding commitments.
- **Broad workspace-wide Slack history ingestion.** The Onboarding Scan uses
  only workspace metadata and bounded external research.
- **Claude Managed Agents as the primary runtime.** Vercel Eve owns the
  durable workflow layer.
- **Voice/video or real-time messaging outside Slack.** All client and admin
  surfaces are Slack-based.
- **Multi-workspace Client identity in v1.** A Client maps to one Client
  Workspace in the current implementation.

### 4.5 Known gaps between this document and the current implementation

1. **Multi-Vendor marketplace** — Sections 2.F and 3.c describe notifications to external Vendors, side-by-side comparison, and multiple Quotes per Request. The current code drafts a single Quote against the house Vendor (see ADR-0008).
2. **Post-acceptance handoff** — Sections 2.J and 3.g describe delivery handoff, Finance pass-off, and accepted Quotes becoming Past Quotes automatically. These are not fully wired in v1.
3. **Analytics and pipeline reporting** — Section 2.N describes conversion funnels and revenue reporting. `/pipeline` exists as an operational queue, but aggregate analytics are not built.
4. **Approval/Budget Approver persona** — P2 (Client Budget/Decision Approver) is in the ideal-state vision but has no dedicated UI or gating in the MVP; approval is mediated by Propaganda Admin review.
5. **Corpus versioning** — Section 2.L mentions versioning the corpus. Services and Past Quotes can be curated via admin APIs but are not versioned.

### 4.6 Source mapping

| Section                                     | Source                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1. Personas, 2. User Stories, 3. User Flows | Original `docs/user-stories-and-flows.md` from PR #37                                                                               |
| 4. Implementation status and known gaps     | `.omo/session-work/usf-gap-report.md`, `.omo/session-work/usf-system-actors.md`, `docs/adr/0008-admin-is-the-only-vendor-in-mvp.md` |

---

_End of merged document._
