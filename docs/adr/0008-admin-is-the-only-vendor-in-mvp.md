---
status: accepted
---

# Admin is the only Vendor in the MVP

Agency treats Propaganda (the house Vendor) as the only Vendor that can provide a Quote. Every confirmed Brief produces exactly one internal Quote drafted against the house Vendor and reviewed by a Propaganda Admin. The multi-Vendor marketplace described in `docs/plans/vendor-quote-notification-flow.md` is deliberately deferred.

The schema already has a generic `vendors` table, `vendorServices` joins, and a `findVendorsForBrief` matcher so that an external pool can be added later. But `src/quote/trigger.ts` hard-codes `ensureHouseVendor()` and produces a single Quote, and `src/vendors/house.ts` seeds one canonical "Propaganda" row on first use. No code path today notifies or waits for an external Vendor.

## Considered Options

- **Build the multi-Vendor marketplace now** — rejected. It adds Slack notifications to external Vendor workspaces, Vendor review channels, side-by-side Quote comparison, and a routing policy for matching Briefs to Vendors. That is a meaningful product surface with its own UX, trust, and ops concerns, and the current team priority is proving the Admin-led Quote flow end-to-end.
- **Admin-only Quote, but keep the generic schema** — chosen. The house Vendor is represented as a normal `vendors` row with an `active` flag and service links, so the domain model and persistence layer do not need a migration later. The Quote trigger is the only place that collapses the future decision space to one Vendor.

## Consequences

- A Brief always yields one Quote. There is no comparison step, no Vendor notification, and no "pending vendor quotes" state in the Request lifecycle.
- `findVendorsForBrief` exists but is not invoked from the Quote trigger. If it is reused prematurely, it will return only the Propaganda house Vendor until external Vendors are seeded.
- The public Quote page and client-facing tiers are designed for a single approved Quote. Adding multi-Vendor comparison will require UI changes to the public page and the admin review thread.
- When the marketplace is introduced, the minimal change is to replace `ensureHouseVendor()` in `src/quote/trigger.ts` with a call to `findVendorsForBrief` and fan out Quote drafts to each matched Vendor.
