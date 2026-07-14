# Agency — User-Stories Gap Analysis (Vision vs. Build)

> Companion to `docs/user-stories-and-flows.md`. This maps the 19 personas and 107 user
> stories in that ideal-state spec against what is **actually wired** in the codebase as of
> this branch. Verdicts are evidence-based (files opened, not names trusted). "DB column/table
> exists but nothing reads or writes it in a live path" is scored a **gap**, not a feature.
>
> **Transport note.** Two Slack transports coexist. The **live** path is the self-hosted
> single-stream ingest `agent/channels/slack-self-hosted.ts` → `src/slack/eve-channel.ts`
> (`runChannelIntake`), per ADR-0007. A **legacy** Hono path (`src/slack/events.ts` →
> `src/handlers/*`) still exists and diverges in places (e.g. `handlers/direct-message.ts` is
> onboarding-only and never creates Requests). Both drive the same `runIntake` state machine.

---

## 1. Executive Summary

**Headline coverage (107 stories):**

| Status | Count | Share |
|---|---|---|
| **Built** (wired end-to-end) | 35 | **33%** |
| **Partial** (foundation, incomplete) | 27 | **25%** |
| **Missing** (no meaningful impl) | 45 | **42%** |

**Among the 27 P0 must-haves:** **17 Built (63%), 9 Partial (33%), 1 Missing (4%).** The P0
spine — install/OAuth, thread↔Request mapping, intake→Brief, corpus-anchored quote drafting,
admin review/approve/send-back, hosted quote-page delivery, durable lifecycle status,
audit-write, tenant isolation — is genuinely shipped. The single fully-missing P0 is
transparency of what Agency can read (story 3). The P0 *Partials* cluster on the **trust
boundary** (approval is gated by Slack channel visibility, not the admin roster) and on
**"confirmed facts only"** memory semantics.

**The build is a strong, coherent implementation of the left half of the funnel (install →
intake → Brief → internal quote → review → deliver) and almost none of the right half
(client decision → handoff → analytics → offboarding).** The vision's lifecycle terminates at
`Accepted / Handoff`; the code terminates at `SentToClient` / `Closed`. That one missing state
family cascades into most of the highest-value gaps.

**The 7 sharpest, highest-value gaps (prose):**

1. **No client decision loop. Accept / Decline / Counter does not exist** and is partly
   *decorative theatre*: the hosted quote page renders a polished 3-tier selectable rail
   (`src/quote/page/render.ts`), but tier selection only updates a CTA label in inline JS and
   **persists nothing** — the only real action is an external "Book a call" Cal.com link. There
   is no `Accepted`/`Declined`/`Countered` status, no button, no handler. This is the product's
   center of gravity and it is unbuilt.
2. **Multi-vendor bidding is fake.** `docs/plans/vendor-quote-notification-flow.md` reads like
   shipped behavior, but `src/vendors/match.ts` (`findVendorsForBrief` et al.) has **zero
   callers**. Every quote is drafted against one hardcoded house vendor (`ensureHouseVendor`).
   `vendor_services`, `vendors.slackWorkspaceId`, `vendors.reviewChannelId` are DB scaffolding
   with no live reader/writer.
3. **Post-acceptance handoff is entirely absent** — no handoff package, kickoff trigger,
   finance handoff, delivery-contact intro, or contract flag. Because there is no acceptance
   event, nothing can trigger it. The whole of journey stage J is unbuilt.
4. **Leadership pipeline analytics don't exist and can't be computed as-is** — no funnel, cycle
   time, quoted-vs-accepted value, win/loss, or demand-by-service. The funnel's "Accepted" leg
   is unmeasurable without new terminal states. `/pipeline` is a live-board list only, not
   analytics.
5. **The trust gate is softer than the spec claims.** `approveQuote`/`requestEdits`/
   `sendBackForClientInfo` (`src/review/actions.ts:147-149`) deliberately **skip the admin-role
   check** — authorization = "who can see the review channel." The `propaganda_admins` roster
   and composite resolver exist and gate `/pipeline`, but *not* the approve buttons.
6. **No SLA / aging / reminders / abandonment machinery of any kind** — no scheduler, no
   parked state, no per-stage timers, no stalled-request nudges, no vendor reminders. Requests
   resume implicitly on the next inbound message, but nothing proactively parks or revives them.
7. **No offboarding / data-transparency surface** — no `app_uninstalled` route (uninstall is
   never detected), no client data export/deletion flow, no "what memory do you hold about us,"
   no archive concept. Audit is richly *written* but has **no query/read API** (only one narrow
   `request.created` lookup reads `request_activity`).

**Verdict:** roughly **one-third of the vision is real and well-engineered**, concentrated in
the intake-to-delivery core; the client-side decision, the two-sided marketplace, and the
entire back half (handoff, analytics, SLAs, offboarding, disputes) are largely aspirational.
The build is a credible v1 of "concierge intake + human-gated quote delivery," not yet the
two-sided, closed-loop pipeline the document describes.

---

## 2. Persona Coverage

| # | Persona | Core/Asp. | Verdict | Evidence / why |
|---|---|---|---|---|
| P1 | Client Requester | Core | **Served** | Mention→thread intake, `/requests`, memory recall (`eve-channel.ts`, `handlers/requests-command.ts`, `memory/store.ts`). |
| P2 | Client Budget/Decision Approver | Core | **Absent** | No approver concept, no value gating, no accept/decline/counter (grep clean; `REQUEST_STATUSES` has no Accepted). |
| P3 | Client Workspace Admin / Installer | Core | **Partial** | OAuth install built (`slack/oauth.ts`); channel scoping (`invited_channels`) always `[]`/unread; no clean uninstall or read-transparency. |
| P4 | Client Collaborator / Watcher | Asp. | **Partial** | Any teammate's thread reply feeds intake, no author-lock (`slack-self-hosted.ts:456`); no subscribe/mute/ownership model. |
| P5 | Propaganda Admin / Reviewer | Core | **Served** | Review post, edit-by-instruction, approve, send-back (`review/publisher.ts`, `review/actions.ts`). Caveat: approval not role-gated. |
| P6 | Propaganda Account Manager | Core | **Partial** | No AM role; `/pipeline` gives a global board (not per-account); memory editable via admin API only. |
| P7 | Propaganda Leadership | Core (mature) | **Absent** | No analytics/funnel/revenue surface anywhere. |
| P8 | Corpus Curator / Pricing Authority | Core | **Served** | Full Service/Past-Quote CRUD + agent-suggestion review queue (`corpus/manager.ts`, `corpus/admin.ts`). |
| P9 | Propaganda Finance / Billing | Asp. | **Absent** | No commercial-terms handoff (no acceptance to hand off). |
| P10 | Propaganda Delivery Lead / Producer | Asp. | **Absent** | No handoff package / kickoff (stage J unbuilt). |
| P11 | Vendor (Quoting Org) | Core (house) | **Partial** | House vendor served (`vendors/house.ts`); invited/external vendors, notifications, submissions all absent (`vendors/match.ts` dead). |
| P12 | Vendor Admin | Asp. | **Absent** | No vendor self-service, seats, availability, or stats. |
| P13 | Partner | Asp. | **Absent** | No partner concept in code. |
| P14 | Intake Agent | Core | **Served** | `intake/agent.ts` state machine: collect → research → summarize → confirm. |
| P15 | Research Agent | Core | **Served** | Bounded pass, sourced notes w/ confidence (`research/runner.ts`, `research_notes`). Caveat: web source stubbed unless `RESEARCH_SOURCE=web`. |
| P16 | Memory Agent | Core | **Served** | Install onboarding scan + relevance-bounded retrieval (`memory/onboarding.ts`, `memory/store.ts`). Caveat: "confirmed facts only" is a prompt rule, not enforced. |
| P17 | Quote Agent | Core | **Served** | Corpus-RAG draft w/ 3 tiers (`quote/retrieve.ts`, `quote/draft.ts`, `quote/trigger.ts`). |
| P18 | Review Publisher & Client Messenger | Core (gate) | **Served** | `review/publisher.ts` + `client-messenger/deliver.ts`. Caveat: the "gate" is channel-visibility, not role-enforced. |
| P19 | Audit Logger / Compliance | Asp.→Core | **Partial** | Broad write coverage (`audit/logger.ts` widely called); **no query/read API**, no export. |

**Served 8 / Partial 5 / Absent 6.**

---

## 3. Story Coverage by Journey Stage

Legend: **B** = Built · **P** = Partial · **M** = Missing.

### A. Discovery, Install & Onboarding
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 1 | Discover + install minimally | P0 | **B** | `slack/oauth.ts` `buildInstallUrl`/`completeInstall`; routes in `slack-self-hosted.ts:523`. | — |
| 2 | Silent install, invite-only channels | P0 | **P** | Minimal scopes (no `chat:write.public`); but `invited_channels` always `[]`, never read (`memory/onboarding.ts:88`). | Persist joined channels + enforce channel allow-list at event ingress. |
| 3 | See plainly what it can/can't read | P0 | **M** | Only `docs/slack-setup.md`; no runtime disclosure. | Add an in-Slack "here's my access" message post-install. |
| 4 | Derive Client identity from metadata | P0 | **B** | `memory/onboarding.ts` `deriveClientName/Domain`; `clients/lookup.ts`. | — |
| 5 | Correct Client identity post-install | P0 | **B** | `clients.verified/needsVerification`; live placeholder correction `clients/lookup.ts:21`. | — |
| 6 | Lightweight Onboarding Scan | P1 | **B** | `memory/onboarding.ts` `runOnboardingScan` (external research stubbed unless `SEARCH_API_URL`). | Wire a real search source. |
| 7 | Conversational DM onboarding, no re-onboard | P1 | **B** | Onboarding gate + idempotent on `slackWorkspaceId` (`eve-channel.ts:133`, `onboarding.ts:54`). | — |
| 8 | Designate budget Approver | P1 | **M** | No approver concept. | Add approver role table + designation. |
| 9 | Guided first-Request walkthrough | P2 | **M** | None. | — |
| 10 | Per-Client defaults (tone/channel/approvers) | P2 | **M** | Single global review channel via env; no per-client config. | Per-client settings table. |

### B. Identity, Trust & Permissions
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 11 | Only configured Admins approve | P0 | **P** | Roster + composite resolver exist (`permissions/admin.ts`), gate `/pipeline`; but approve buttons skip the check (`review/actions.ts:147`). | Call `isAdmin` inside `approveQuote`/`requestEdits`/`sendBack`. |
| 12 | Client sees only own workspace | P0 | **B** | `team_id`→workspace server-side; `listActiveRequests` filters by workspace (`handlers/requests-command.ts`). | — |
| 13 | Manage roster of Admins/AMs/Curators | P1 | **P** | Admin CRUD built (`admin/admins.ts`); **no AM/Curator roles** — binary admin only. | Add role dimension. |
| 14 | Vendor Admin manage seats/responders | P1 | **M** | No vendor self-service. | — |
| 15 | Required approver on high-value Requests | P1 | **M** | No approver/threshold logic. | — |
| 16 | Leadership analytics access w/o approval | P2 | **M** | No leadership role, no analytics. | — |

### C. Request Intake Conversation
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 17 | Mention Agency in a channel | P0 | **B** | `runChannelMentionIntake` (`slack-self-hosted.ts:419`). | — |
| 18 | Dedicated thread, one thread=one Request | P0 | **B** | `uniqueIndex requests_thread_idx` + `ConflictError` pre-check (`schema.ts:110`, `lifecycle/manager.ts:160`). | — |
| 19 | Focused follow-up questions | P0 | **B** | `intake/agent.ts` `handleCollection`; lean field gate `intake/questions.ts`. | — |
| 20 | One thread↔one active Request; new ask→new Request | P0 | **P** | New top-level mention/DM creates a Request; a *separate ask inside the same thread* does not fork. No intent-split detection. | Detect "different project" in-thread and spawn a new Request. |
| 21 | Remember prior company context | P1 | **B** | `eve.invokeMemoryRetrieve` in intake context (`intake/context.ts:95`). | — |
| 22 | Retrieve only relevant memory snippets | P1 | **P** | pgvector top-K (`memory/store.ts:66`), but **no relevance threshold**; embeddings default to a non-semantic stub unless `EMBEDDING_API_URL`. | Add min-score cutoff + real embeddings. |
| 23 | Collaborator adds detail/correction | P1 | **B** | No author-lock on thread replies (`eve-channel.ts:169`). | — |
| 24 | Attach files/links/examples | P2 | **P** | Links captured as `briefs.references` text; **file uploads dropped** (`router.ts:123` `unsupported_subtype`). | Ingest Slack `file_share` + store attachment refs. |
| 25 | Start Request by DM | P2 | **P** | DM hits onboarding gate first; real Request only via `eve-channel` after onboarding; legacy `handlers/direct-message.ts` never creates a Request. | Let a post-onboarding DM open a project Request directly. |

### D. Clarification & Research
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 26 | Research Pass only on unfamiliar terms | P1 | **B** | LLM-decided `researchTopics` (`intake/questions.ts:115`); pass in `intake/agent.ts:273`. Prompt-driven, not a deterministic detector. | — |
| 27 | Findings as sourced notes (URL/confidence/ts) | P1 | **B** | `research_notes` w/ `url`, confidence enum; `research/runner.ts`. | — |
| 28 | Ask only what can't be inferred | P1 | **B** | `unresolvedFields` + deferral (`intake/questions.ts:153`). | — |
| 29 | AM sees Research notes behind a Brief | P2 | **M** | Notes stored but never surfaced; no AM role/view. | Surface notes in review post. |
| 30 | Handle out-of-scope / non-project messages | P2 | **P** | Ambient thread chatter ignored (`eve-channel.ts:149`); but **any @mention/DM unconditionally spawns a Request** — no scope classifier. | Add intent/scope gate at mention time. |

### E. Brief Confirmation
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 31 | Confirm understanding before Propaganda | P0 | **B** | `runSummaryTurn` playback + `confirmed` gate (`intake/agent.ts:226`). | — |
| 32 | Confirm core Brief fields | P0 | **B** | goal/serviceCategory/deliverables/deadline/budgetSignal confirmed; `constraints` captured but not in the confirm gate. | (Minor) add constraints to confirm set. |
| 33 | Edit/reject confirmed Brief | P1 | **B** | Corrections folded into summary loop before persistence. | — |
| 34 | AM sees confirmed Brief before quoting | P1 | **P** | Brief appears in the review post — but *with* the quote, not as a pre-quote checkpoint; no AM role. | Optional pre-quote review gate. |
| 35 | Shareable Brief summary for stakeholders | P2 | **P** | Summary played back in-thread; no shareable artifact/page. | Render a Brief page. |

### F. Vendor Matching & Multi-Vendor Quoting
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 36 | Match via Vendor Services; Propaganda house default | P0 | **P** | House always quotes (`quote/trigger.ts` `ensureHouseVendor`); `findVendorsForBrief` is dead code. | Wire matching into drafting orchestration. |
| 37 | Invite additional Vendors | P1 | **M** | No invite path. | — |
| 38 | Vendor notified with Brief | P1 | **M** | No vendor notification module. | — |
| 39 | Vendor submits Quote | P1 | **M** | No vendor action handler. | — |
| 40 | Admin sees all Vendor Quotes side-by-side | P1 | **P** | `formatter.ts:222` loops `quotes[]` — structurally N, but only 1 house quote ever exists. | Needs real vendor quotes to populate. |
| 41 | Vendor declines/passes | P1 | **M** | No status/code. | — |
| 42 | Propaganda primary, vendors secondary | P2 | **B** | House-first is the only path (holds by construction). | — |
| 43 | Match quality improves w/ Vendor Services | P2 | **M** | No matching in use. | — |
| 44 | Surface a Partner at discretion (never auto) | P2 | **M** | No partner concept (never-auto holds vacuously). | — |

### G. Internal Review & Approval
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 45 | Draft Brief & Quote from Services + Past Quotes | P0 | **B** | `quote/retrieve.ts` (pgvector) + `quote/draft.ts` `generateObject`. | — |
| 46 | Review & edit Quote in Propaganda WS | P0 | **B** | `review/publisher.ts`; edit = LLM-regeneration from instructions (`review/actions.ts` `requestEdits`), not direct field edit. | (Nice-to-have) direct field edit. |
| 47 | Approve internal Quote + client next step | P0 | **P** | Single `approveQuote` → deliver; delivery only via approve (so no unsigned send) — but not two-step and not role-gated. | Add role check; optionally split approvals. |
| 48 | Preview exact client message + Quote page | P0 | **P** | Page preview button built + pre-warmed (`formatter.ts:130`, `publisher.ts:83`); Slack message only *described* in modal, not shown verbatim. | Render the exact `buildClientApprovalMessage` text. |
| 49 | Send Request back for client clarification | P1 | **B** | `send_back` → `NeedsClientInfo` loop closes via `followup.ts`. | — |
| 50 | See status of every active Request | P1 | **B** | `/pipeline` (`handlers/pipeline-command.ts`). | — |
| 51 | Control price/timeline visibility client-facing | P1 | **P** | Slack message is fixed copy (no price); page shows tier prices unconditionally; **no toggle**. | Add per-quote client-pricing visibility flag. |
| 52 | Internal notes on a Quote draft | P2 | **P** | Note captured only at approval time, stored in the mis-named `clientFacingMessage` column. | Allow notes during review. |
| 53 | SLA/aging indicators on review queue | P2 | **M** | No aging/SLA logic. | — |

### H. Negotiation & Revisions
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 54 | Client asks/pushes back in-thread | P1 | **P** | `client-response-agent` is a **keyword matcher** (`.includes`), not an LLM; can answer canned copy or route to intake. No structured negotiation. | Real generative Q&A + counter capture. |
| 55 | Produce revised Quote from feedback | P1 | **P** | Admin `requestEdits` regenerates — but **overwrites the row** and isn't client-feedback-driven. | Client-feedback→revision path + versioning. |
| 56 | Approver requests changes before accepting | P1 | **M** | No approver, no accept. | — |
| 57 | Revision history of a Quote | P2 | **M** | `updateQuote` mutates in place; no version columns. | Version/history table. |
| 58 | Vendor submits revised Quote | P2 | **M** | No vendor flow. | — |

### I. Quote Delivery & Client Acceptance
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 59 | Clear next-step message after review | P0 | **B** | `client-messenger/deliver.ts` `deliverApprovedMessage`. | — |
| 60 | Quote as hosted inline page + unfurl/OG | P0 | **B** | `quote/page/serve.ts` (inline HTML), `page/meta.ts` (OG), `page/og.ts` (dynamic image). | — |
| 61 | Ask for missing info if Propaganda needs it | P0 | **B** | `send_back`/`NeedsClientInfo` reopen loop. | — |
| 62 | Accept / Decline / Counter a Quote | P1 | **M** | **No status, button, or handler.** Page tier selection is client-side-only JS (`render.ts:420`) persisting nothing. | Add decision states + buttons + handler + audit. |
| 63 | Re-fetch Quote (access re-checked server-side) | P1 | **P** | `/quote` resolves workspace server-side (`handlers/quote-command.ts`); but page is a public UUID with no per-viewer check; PDF re-check code is dead/commented. | Per-viewer access check on page. |
| 64 | Command to see active Requests + status | P1 | **B** | `/requests` (`handlers/requests-command.ts`, `request-status-formatter.ts`). | — |
| 65 | Shareable Quote link for stakeholders | P2 | **B** | Stable branded `/q/:id` link (`page/url.ts`). | — |
| 66 | Accepted Quote locked & versioned | P2 | **M** | No accepted concept, no lock/version. | — |

### J. Post-Acceptance Handoff
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 67 | Handoff package (Brief+Quote+assumptions+Memory) | P1 | **M** | No handoff code (grep clean). | Assemble package on acceptance. |
| 68 | Acceptance triggers kickoff | P1 | **M** | None. | — |
| 69 | Finance handoff of commercial terms | P1 | **M** | None. | — |
| 70 | Client told who delivery contact is | P2 | **M** | Only a generic "book a call" link on the page. | — |
| 71 | Flag accepted Quote for contract generation | P2 | **M** | None. | — |

### K. Memory & Context Management
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 72 | Update Memory only from confirmed facts | P0 | **P** | Source-tagged + `NOT NULL` source; but "confirmed" is a **prompt rule** (`onboarding/instructions.md:38`), and web-research findings are written as facts. | Enforce a confirmation gate before persisting. |
| 73 | View/edit Client Memory | P1 | **B** | Admin memory API incl. `DELETE /admin/memory/:id` (`admin/memory.ts`). | — |
| 74 | Every memory update source-tagged + audited | P1 | **P** | Update/delete audited; **create (`saveMemory`) is not audited**. | Audit inserts too. |
| 75 | Memory carries relationship prefs (tone/contacts/no-go) | P2 | **M** | Memory is generic free-text `content`; no structured prefs. | — |
| 76 | Client Admin requests what Memory is held | P2 | **M** | No transparency endpoint. | — |

### L. Corpus & Pricing Curation
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 77 | Curate Service catalog & Past Quotes | P0 | **B** | `corpus/manager.ts` + `corpus/admin.ts` CRUD w/ embedding regen. | — |
| 78 | Only approved Quotes become Past Quotes | P0 | **P** | `importPastQuote` is manual (seed + admin route only); **no accepted→Past-Quote automation**. Guarantee holds only because promotion is entirely manual. | Wire acceptance to promote into `past_quotes`. |
| 79 | Review/accept-reject agent-suggested additions | P1 | **B** | `corpus_suggestions` queue + `reviewCorpusSuggestion` (`corpus/manager.ts`). | — |
| 80 | Corpus versioned | P2 | **M** | Updates overwrite; no version columns. | — |
| 81 | Quote Agent suggests recurring Service/pattern | P2 | **P** | `submitCorpusSuggestion` mechanism exists; no verified live path where the Quote Agent auto-suggests. | Wire a suggest tool into the quote agent. |

### M. Notifications, Reminders & SLAs
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 82 | Admin notified when Request awaits review | P1 | **B** | `review/publisher.ts` posts to review channel (`quote/trigger.ts:89`). | — |
| 83 | Client notified in-thread when next step ready | P1 | **B** | `deliver.ts` posts to client thread w/ client-workspace token. | — |
| 84 | Vendor reminder if no response | P1 | **M** | No vendor flow / scheduler. | — |
| 85 | AM reminders when stalled client-side | P2 | **M** | No reminder engine. | — |
| 86 | Configurable SLA timers per stage | P2 | **M** | None. | — |

### N. Pipeline, Analytics & Reporting
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 87 | Pipeline board gated to review channel + Admins | P1 | **B** | `handlePipelineCommand` double-gate channel+admin (`handlers/pipeline-command.ts:128`). | — |
| 88 | Conversion funnel + cycle times | P1 | **M** | No analytics; "Accepted" leg unmeasurable (no state). | Add terminal states + funnel query. |
| 89 | Total/per-Client quoted vs accepted value | P1 | **M** | No revenue rollup; no accepted value. | — |
| 90 | Win/loss reasons captured at close | P2 | **M** | No close-reason capture. | — |
| 91 | Demand-by-Service reporting | P2 | **M** | None. | — |
| 92 | Vendor win-rate / match-quality stats | P2 | **M** | None. | — |

### O. Permissions & Audit
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 93 | Enforce only Admins approve client-facing | P0 | **P** | Roster/resolver exist and gate `/pipeline`; **approve buttons are not gated** (`review/actions.ts:147`). | Add admin check to approval actions. |
| 94 | Audit-log sends/approvals/memory/broad actions | P0 | **B** | `audit/logger.ts` widely called (deliver, quote create/update, memory, corpus, lifecycle). Approval logged as `quote.updated` w/ `approvedAt`. | (Minor) distinct `quote.approved` action. |
| 95 | Query the audit trail for a Request | P1 | **M** | Only `clients/lookup.ts:117` reads `request_activity` (one narrow filter); no timeline API. | Add a per-Request audit query. |
| 96 | Client export of Requests/Briefs/Quotes | P2 | **M** | No export. | — |

### P. Error, Edge & Abandonment
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 97 | Durable Request statuses to resume after crash | P0 | **B** | `request_status` enum + `context` JSONB + `resume.ts`; intake state is DB-backed. | — |
| 98 | Gracefully park abandoned Request, resumable | P1 | **P** | Resumes implicitly on next message (context persists); **no parked state, no sweeper**. | Add parked state + timeout revival. |
| 99 | Honest path when no Vendor available/willing | P1 | **P** | House vendor always quotes, so "never silence" holds — but there is **no honest "cannot help" fallback** flow. | Add a no-fit decline path. |
| 100 | Clear message if declined / out of scope | P1 | **M** | No decline/out-of-scope client messaging; `Closed` is silent. | Add close-reason client message. |
| 101 | Handle Client uninstalling mid-Request | P1 | **M** | No `app_uninstalled`/`tokens_revoked` route; delivery just fails on revoked token. | Add uninstall event route + cleanup. |
| 102 | Dispute path when Client contests a Quote | P2 | **M** | No dispute concept. | — |
| 103 | Detect duplicate/overlapping Requests | P2 | **M** | Only event-id dedup + thread-uniqueness; no cross-thread overlap detection. | — |

### Q. Offboarding
| # | Summary | Pri | St | Evidence | Gap to close |
|---|---|---|---|---|---|
| 104 | Uninstall cleanly, revoke, resolve in-flight | P1 | **M** | No uninstall route; install row never removed. | Uninstall handler + in-flight resolution. |
| 105 | Request deletion/export on offboarding | P1 | **M** | Admin memory delete exists, but no client offboarding export/deletion flow. | Data export + deletion endpoint. |
| 106 | Requests archived (not deleted) by default | P2 | **P** | History de-facto retained (nothing deletes; `Closed` terminal), but no explicit archive concept. | Add archive flag. |
| 107 | Vendor Admin offboards vendor org | P2 | **M** | `vendors.active` DB-only; no toggle path. | — |

---

## 4. Top Gaps, Ranked by Product Value

### 1. Client Accept / Decline / Counter as a first-class recorded action — *validated: truly absent (and partly fake)*
- **Missing:** no `Accepted`/`Declined`/`Countered` status in `REQUEST_STATUSES`, no button/handler, no audit of a client decision. The polished 3-tier rail on the hosted page (`src/quote/page/render.ts`) is **decorative** — selection updates a CTA label via inline JS and persists nothing; the only real action is an external Cal.com link.
- **Unblocks:** P2 Budget Approver; stories 62, 66, 56; the entire funnel (88–90); the acceptance trigger that all of stage J depends on.
- **Effort:** **M** (new states + decision buttons on page/thread + handler + audit + lock-on-accept).
- **Next step:** add `Accepted/Declined/Countered` states, an Accept/Decline/Counter action from the quote page (or Slack thread) that writes a decision row + audit event and locks the quote.

### 2. Post-acceptance handoff to real work — *validated: entirely absent*
- **Missing:** stage J in full — handoff package, kickoff trigger, finance handoff, delivery-contact intro, contract flag. Nothing can fire it because there's no acceptance event.
- **Unblocks:** P9 Finance, P10 Delivery Lead; stories 67–71, 70.
- **Effort:** **M** (depends on Gap 1).
- **Next step:** on `Accepted`, assemble `{Brief, Quote, assumptions, relevant Memory}` and post a kickoff message naming a delivery owner; promote the quote into `past_quotes` (closes story 78).

### 3. True multi-vendor bidding — *validated: fake (PRD-only, dead code)*
- **Missing:** `src/vendors/match.ts` has zero callers; no vendor notification, submission, decline, or side-by-side (the review formatter can render N quotes but only one house quote is ever created). `vendor_services` + vendor Slack columns are unused scaffolding.
- **Unblocks:** P11/P12 vendors; stories 36–41, 43, 58, 84, 92.
- **Effort:** **L** (vendor Slack routing, notification + submission handlers, decline states, reminders).
- **Next step:** wire `findVendorsForBrief` into `runQuoteDrafting` and build a minimal vendor notify→submit→decline loop behind an admin "invite vendors" action.

### 4. Leadership pipeline / revenue analytics — *validated: absent and currently unmeasurable*
- **Missing:** no funnel, cycle time, quoted-vs-accepted value, win/loss, or demand-by-service. The "Accepted" leg cannot be computed without new states (Gap 1). `/pipeline` is a live list, not analytics.
- **Unblocks:** P7 Leadership; stories 88–91.
- **Effort:** **M** (after Gap 1 lands the states + close reasons).
- **Next step:** capture close reason + acceptance timestamps, then add funnel/cycle-time/value queries over `requests` + `quotes`.

### 5. Enforce the trust gate in code — *validated: partly there, deliberately soft*
- **Missing:** `approveQuote`/`requestEdits`/`sendBackForClientInfo` skip the admin check (`src/review/actions.ts:147-149`) — authorization = review-channel visibility. The roster + `createCompositeAdminResolver` already exist and gate `/pipeline`.
- **Unblocks:** stories 11, 93 (both P0); persona P5/P18 trust boundary.
- **Effort:** **S** (call the existing resolver inside the three actions).
- **Next step:** add `isAdmin(userId)` guard to the approval actions; audit-log rejected non-admin attempts.

### 6. SLA / aging + reminders + abandonment — *validated: absent*
- **Missing:** no scheduler, parked state, per-stage timers, stalled-request nudges, or vendor reminders. Requests only resume on the next inbound message.
- **Unblocks:** stories 53, 82(deepen), 84–86, 98.
- **Effort:** **M** (a scheduled sweep over `requests.updatedAt` by status + notification).
- **Next step:** add a cron/queue that flags aging Requests and DMs the owner; introduce a `Parked` status.

### 7. Data transparency & offboarding — *validated: absent (audit write ≠ read)*
- **Missing:** no `app_uninstalled` route, no client export/deletion, no "what memory do you hold," no archive concept, no per-Request audit query (audit is written broadly but read once, narrowly).
- **Unblocks:** stories 3, 76, 95, 96, 101, 104, 105.
- **Effort:** **M** (uninstall event handler; export/delete endpoints; a `request_activity` timeline reader).
- **Next step:** add the uninstall route + a client-facing data export/deletion command and a per-Request audit-trail query.

### 8. Negotiation / revision history & disputes — *validated: partial foundation, no history*
- **Missing:** `requestEdits` overwrites the quote row (no versions); client "push back" is a keyword matcher, not real negotiation; no dispute path.
- **Unblocks:** stories 54, 55, 57, 58, 102.
- **Effort:** **M** (quote version table + a real negotiation loop tied to Gap 1).
- **Next step:** append quote versions instead of mutating, and record client counters as revision events.

**"No vendor available" honest fallback — validated:** *partly there.* Because the house vendor always quotes, the spec's "never silence" property holds by construction — but there is no honest "we can't help with this" decline flow (story 99/100). The fallback exists only in the trivial sense.

---

## 5. Quick Wins vs. Big Bets

| Quick Wins (S, high leverage) | Big Bets (M–L, structural) |
|---|---|
| Enforce admin check in `review/actions.ts` (stories 11, 93 — two P0s, ~1 call). | Client Accept/Decline/Counter + new lifecycle states (unlocks J, N, negotiation). |
| Audit `saveMemory` inserts (story 74). | Post-acceptance handoff package + kickoff (stage J). |
| Add distinct `quote.approved` audit action (story 94 fidelity). | True multi-vendor bidding loop (stage F, notifications, reminders). |
| Post-install "here's what I can read" message (story 3, P0). | Leadership analytics / funnel / revenue (stage N). |
| Add a per-Request audit-trail query over the existing index (story 95). | SLA/aging + reminder scheduler + `Parked` state (stages M, P). |
| Persist joined channels + enforce allow-list (story 2). | Offboarding: uninstall route + data export/deletion (stage Q). |
| Render exact client message text in the approve modal (story 48). | Quote versioning + real negotiation history (stage H). |
| Relevance threshold + real embeddings via `EMBEDDING_API_URL` (story 22). | Client decision → `Accepted` Quote → `Past Quote` promotion loop (stories 66, 78). |

---

*Method: verdicts derived from direct source reads of `src/`, `agent/`, `docs/`, `tests/` on
this branch. Config-gated stubs (embeddings, research/search sources) are scored on wiring, not
on whether env is set — noted inline where semantic value depends on `EMBEDDING_API_URL` /
`RESEARCH_SOURCE` / `SEARCH_API_URL`.*
