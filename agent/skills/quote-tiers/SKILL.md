---
description: "How to turn a single internal Quote draft into three client-facing pricing tiers (Comprehensive / Standard / Essential) for the client-facing quote page."
---

# Quote Tiers Skill

Use this whenever drafting a Quote. Every Quote ships the client three pricing
options so they can pick the level of investment that fits them. The tiers are
the only quote content the client sees (they render on the client-facing quote
page), so they must stay clean and client-safe.

## The three tiers

Produce **exactly three** tiers, ordered highest to lowest:

1. **Comprehensive** — the most complete, "everything included" option. Anchor
   its price to the draft's overall price; this is the top of the range.
2. **Standard** — a balanced middle. Drops the nice-to-haves but still delivers
   the core outcome, at a lower price than Comprehensive.
3. **Essential** — a lean, minimum-viable version of the work, at the lowest
   price.

The labels are applied by position, so always return the tiers in
highest → lowest order.

## Each tier carries only

- `summary` — one line on what this tier delivers.
- `deliverables` — the concrete work included, as a list.
- `price` — a price or range. Prices must **step down** from Comprehensive to
  Essential.
- `timeline` — an estimate for that tier.

## Hard rules

- **Client-facing.** Never put assumptions, caveats, open questions, risks, or
  uncertainty inside a tier. Those belong only in the Quote's separate
  `assumptions` / `uncertainty` fields, which the client never sees.
- **No invented numbers.** Ground prices in the draft price, the Service
  Catalog (`docs/services.md`), and any relevant Past Quotes. Keep them at
  realistic NYC senior-team rates.
- **Reflect current understanding only.** The quote page tells the client these
  options reflect our current understanding and that an intro call will clarify
  scope — so do not over-commit. Describe the work and the price, nothing more.
