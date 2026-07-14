# Vendor Quote Notification Flow — Implementation PRD

## Problem Statement

Today, when a client Request is confirmed as a Brief, Agency does not reach out to the Vendors that could fulfil it. The `vendor_services` table exists and links Vendors to Services, but no code writes to it or uses it to notify Vendors. The Quote Agent can draft internal Quotes, but that trigger is not wired to run automatically after Brief confirmation, and Vendors are never given a chance to review or submit their own Quotes. As a result, Propaganda Admins cannot compare Quotes from multiple Vendors and pick the best one to send back to the client.

## Solution

When a client confirms a Brief, Agency will automatically:

1. Match the Brief to active Vendors that provide the relevant Service.
2. Draft an initial internal Quote for each matched Vendor.
3. Notify each Vendor in their configured Slack channel with the Brief summary and a way to review or edit their draft Quote.
4. Collect each Vendor’s submitted Quote.
5. Surface all submitted Quotes in the existing Propaganda Workspace review thread.
6. Let a Propaganda Admin approve one Quote and deliver it to the client.

## User Stories

1. As a Propaganda Admin, I want Vendors to be notified automatically when a Brief is confirmed, so that I do not have to chase them manually.
2. As a Propaganda Admin, I want each matched Vendor to submit their own Quote, so that I can compare options before approving one.
3. As a Vendor, I want to receive a Slack notification with the Brief details, so that I can decide whether to quote.
4. As a Vendor, I want to edit the draft Quote before submitting it, so that the price, scope, and timeline reflect my actual offering.
5. As a Vendor, I want to submit my final Quote with one action, so that the process is fast and clear.
6. As a Propaganda Admin, I want to see which Vendor Quotes are still pending and which are submitted, so that I know when the review is ready.
7. As a Propaganda Admin, I want to review all submitted Quotes in one Slack thread, so that I can compare them side by side.
8. As a Propaganda Admin, I want to approve the best Quote and add a client-facing message, so that the client receives a polished recommendation.
9. As a Client, I want to receive the approved Quote and next steps in my original thread, so that the experience feels seamless.
10. As a system, I want to log every Vendor notification and Quote submission, so that the audit trail is complete.
11. As a system, I want to fall back gracefully when a Vendor has no Slack channel configured, so that the Quote still appears in the internal review thread.
12. As a system, I want to enforce that only the matching Vendors for a Brief are invited to quote, so that irrelevant Vendors are not notified.
13. As a Propaganda Admin, I want to request edits on a submitted Vendor Quote, so that I can refine it before approval.
14. As a Vendor, I want to receive a follow-up notification when edits are requested, so that I can update my Quote.
15. As a system, I want to support multiple Quotes per Request, so that each Vendor can submit independently.

## Implementation Decisions

- **Trigger point**: Quote drafting and Vendor notification will start immediately after the Intake Agent transitions a Request to `BriefConfirmed`. This keeps the workflow event-driven and avoids a separate background worker.

- **Vendor matching**: Reuse the existing `findVendorsForBrief` helper. It already joins `vendor_services`, `vendors`, and `services` and falls back to all active Vendors when the Brief has no `serviceCategory`.

- **Initial Quote drafting**: The existing AI Quote Agent will draft an initial Quote per matched Vendor. This gives Vendors a starting point and avoids requiring them to author a Quote from scratch.

- **Vendor notification channel**: Vendors have `slackWorkspaceId` and `reviewChannelId` fields. Notifications will be posted to that channel when both are configured. If a Vendor is missing either value, the notification is skipped and the Quote still proceeds to the Propaganda review thread.

- **Vendor response mechanism**: Vendor notifications will include Slack interactive blocks with actions to "Submit Quote" and "Request Edits". A new handler will parse these `block_actions` and update the Quote in the database.

- **Quote status in review UI**: The Propaganda review formatter will display each Quote with a status badge derived from existing Quote fields:
  - `Pending vendor submission` when `createdAt === updatedAt` and `approvedAt` is null.
  - `Submitted` when `updatedAt > createdAt` and `approvedAt` is null.
  - `Approved` when `approvedAt` is set.

- **Admin approval scope**: The admin approves exactly one Quote per Request to send to the client. This matches the current delivery logic, which loads a single approved Quote and sends it to the client thread.

- **Audit logging**: Every Vendor notification, Vendor Quote submission, and admin approval will be recorded through the existing activity log mechanism.

- **Schema changes**: No new tables are required. The existing `vendor_services`, `vendors`, `services`, and `quotes` tables already support the flow. Vendor configuration fields (`slackWorkspaceId`, `reviewChannelId`) are already present on the `vendors` table.

- **Module boundaries**:
  - **Intake Agent**: will gain a dependency on the Quote drafting trigger and invoke it after Brief confirmation.
  - **Quote Trigger**: will be extended with a Vendor notification dependency, called once per matched Vendor after their draft Quote is saved.
  - **Vendor Notification module**: a new deep module that knows how to load a Vendor, decide whether they can be notified, build the Slack message, post it, and log the activity. Its interface is a single function.
  - **Vendor Action Handler**: a new module that parses Slack `block_actions` from Vendor workspaces and routes to the appropriate Quote update.
  - **Review Formatter**: will be extended to render Vendor Quote status badges.
  - **Slack Events Router**: will route Vendor action callbacks to the new handler.

## Testing Decisions

- Tests should verify external behavior, not implementation details. For example, assert that a Vendor notification is sent when a channel is configured and skipped when it is not, rather than asserting internal function call order.
- **Intake Agent tests**: verify that `runQuoteDrafting` is invoked after a Brief is confirmed.
- **Vendor Notification tests**: verify the notification is posted to the configured channel, activity is logged, and the function is a no-op when configuration is missing.
- **Vendor Action Handler tests**: verify that a Vendor can submit or request edits on a Quote and that the database and activity log are updated.
- **Review Formatter tests**: verify that status badges render correctly for pending, submitted, and approved Quotes.
- Prior art: existing tests for `src/quote/trigger.ts`, `src/review/publisher.ts`, `src/review/formatter.ts`, and `src/intake/agent.ts` use dependency injection and in-memory fakes.

## Out of Scope

- Vendor onboarding or a UI to configure Vendor Slack channels.
- Real-time notifications beyond Slack messages.
- Automatic re-engagement of Vendors who do not submit a Quote.
- Payment, contracting, or work assignment after a Quote is approved.
- Changing the single-Quote delivery to the client; the client still receives one approved Quote.
- New database migrations; the existing schema is sufficient.

## Further Notes

- The `vendor_services` table must be populated before this flow can match real Vendors. That seeding or admin configuration is separate from this workflow.
- Because the same Slack bot token is used for both Client Workspaces and the Propaganda Workspace today, posting to a Vendor workspace assumes the bot is installed there. If multi-workspace bot tokens are introduced later, the notification module should accept an optional token.
- The flow should tolerate failures in individual Vendor notifications without failing the entire Request. Each notification is independent after the Quote is saved.
