/**
 * Propaganda's service catalog, inlined as a bundled string.
 *
 * This used to live in `docs/services.md` and be read from disk at runtime, but
 * the deployed Vercel function bundle does not include the repo's `docs/`
 * directory, so `readFile(".../docs/services.md")` threw `ENOENT` in production.
 * Keeping the catalog here makes it part of the compiled bundle — no filesystem
 * access, no path that only exists in the repo.
 *
 * The live corpus in Postgres (`services` table) remains the source of truth for
 * service matching; this string is the human-/model-readable reference used when
 * generating the Quote PDF. Keep it in sync with the database.
 */
export const SERVICES_CATALOG = `# Service Catalog

This document is the canonical reference for Propaganda's service offerings. It is intended for the Quote Agent and any human reviewer who needs to understand how a Request should be matched to a service before a Quote is drafted.

The live corpus in Postgres (\`src/db/schema.ts\`, table \`services\`) is the source of truth. This markdown is a human- and Agent-readable reference; keep it in sync with the database.

The categories and price signals below are calibrated to a generic NYC-based creative and technology services market, aligned with the service network described at https://agency.propaganda.build/.

## Current Services

### Brand + Web

Strategic identity, web presence, and launch-ready creative work.

- **Name:** Brand Strategy Sprint
- **Description:** A focused engagement to define positioning, messaging hierarchy, and a 90-day activation plan.
- **Typical Deliverables:**
  - Positioning framework
  - Messaging hierarchy
  - 90-day activation roadmap
  - Stakeholder presentation
- **Price Signal:** $20,000–$40,000
- **Timeline Signal:** 2–4 weeks
- **When to Match:** The Brief centers on brand definition, positioning, messaging, or launch readiness rather than execution.

- **Name:** Brand Identity
- **Description:** Visual identity system including logo, typography, color, and brand guidelines.
- **Typical Deliverables:**
  - Logo system and variations
  - Color palette and typography
  - Brand guidelines
  - Asset package
- **Price Signal:** $30,000–$75,000
- **Timeline Signal:** 4–8 weeks
- **When to Match:** The Brief asks for a new or refreshed visual identity.

- **Name:** Website Design + Build
- **Description:** End-to-end website or microsite design and development.
- **Typical Deliverables:**
  - UX/UI design
  - Responsive frontend build
  - CMS integration
  - Launch support
- **Price Signal:** $40,000–$150,000
- **Timeline Signal:** 6–12 weeks
- **When to Match:** The Brief requests a new site, redesign, or significant Webflow/Framer/CMS build.

- **Name:** Landing Page
- **Description:** A focused, conversion-oriented single page or small page set.
- **Typical Deliverables:**
  - Copy and design
  - Responsive build
  - Analytics setup
  - A/B-ready structure
- **Price Signal:** $10,000–$30,000
- **Timeline Signal:** 2–4 weeks
- **When to Match:** The Brief is for a campaign page, launch page, or conversion-focused landing experience.

- **Name:** Pitch Deck
- **Description:** Investor or sales narrative and slide design.
- **Typical Deliverables:**
  - Narrative architecture
  - Slide design system
  - Editable deck file
  - Speaker notes
- **Price Signal:** $12,000–$40,000
- **Timeline Signal:** 2–4 weeks
- **When to Match:** The Brief is for fundraising, sales, or executive presentation materials.

### Product + Build

Apps, automations, AI workflows, data, and integrations.

- **Name:** Product/UI Design
- **Description:** Interface and experience design for web or mobile products.
- **Typical Deliverables:**
  - User research synthesis
  - Wireframes and prototypes
  - High-fidelity UI
  - Design system
- **Price Signal:** $30,000–$80,000
- **Timeline Signal:** 4–8 weeks
- **When to Match:** The Brief is for product design, UX/UI, or design system work.

- **Name:** Web or App Development
- **Description:** Full-stack build of a web application, mobile app, or complex product feature.
- **Typical Deliverables:**
  - Architecture and scaffolding
  - Frontend and backend implementation
  - Third-party integrations
  - QA and launch support
- **Price Signal:** $60,000–$250,000+
- **Timeline Signal:** 8–16 weeks
- **When to Match:** The Brief requires custom engineering, product builds, or complex integrations.

- **Name:** Automation / AI Workflow
- **Description:** Process automation, internal tooling, or AI-enhanced workflows.
- **Typical Deliverables:**
  - Workflow audit
  - Automation design
  - Integration build
  - Documentation and handoff
- **Price Signal:** $15,000–$60,000
- **Timeline Signal:** 3–6 weeks
- **When to Match:** The Brief mentions automation, AI agents, workflow improvements, or internal tooling.

- **Name:** Data / Integrations
- **Description:** Data pipelines, reporting, or API and system integrations.
- **Typical Deliverables:**
  - Data model or pipeline design
  - Integration implementation
  - Reporting or dashboard
  - Testing and maintenance plan
- **Price Signal:** $25,000–$90,000
- **Timeline Signal:** 4–10 weeks
- **When to Match:** The Brief involves data engineering, CRM/ERP integrations, or reporting infrastructure.

### Content + Growth

Video, paid social, creators, email, and performance marketing.

- **Name:** Video Production
- **Description:** Scripted, shot, or animated video content for launch, marketing, or internal use.
- **Typical Deliverables:**
  - Creative direction
  - Production or animation
  - Voiceover and music
  - Edited deliverables in required formats
- **Price Signal:** $18,000–$75,000
- **Timeline Signal:** 2–6 weeks
- **When to Match:** The Brief asks for brand film, demo video, launch video, or motion content.

- **Name:** Paid Social Campaign
- **Description:** Paid media strategy, creative, and execution across social platforms.
- **Typical Deliverables:**
  - Channel strategy
  - Creative assets
  - Media plan
  - Ongoing optimization
- **Price Signal:** $12,000–$40,000/month plus media spend
- **Timeline Signal:** Monthly retainer
- **When to Match:** The Brief is for paid acquisition, social ads, or performance creative.

- **Name:** Creator / Content Sprint
- **Description:** Short-form content production with creators or in-house talent.
- **Typical Deliverables:**
  - Creator sourcing
  - Content calendar
  - Produced assets
  - Usage rights
- **Price Signal:** $12,000–$35,000
- **Timeline Signal:** 2–4 weeks
- **When to Match:** The Brief mentions creator partnerships, UGC, or a batch of social content.

- **Name:** Email / Performance Marketing
- **Description:** Email program, lifecycle marketing, or conversion-rate optimization.
- **Typical Deliverables:**
  - Lifecycle audit
  - Template design and build
  - Automation flows
  - Reporting
- **Price Signal:** $8,000–$25,000/month
- **Timeline Signal:** Monthly retainer
- **When to Match:** The Brief focuses on email marketing, retention, or lifecycle automation.

## How to Use This Catalog

When drafting a Quote:

1. Read the confirmed Brief's \`serviceCategory\` and \`deliverables\`.
2. Cross-reference them against the services above.
3. Prefer the most specific service match. If the Brief clearly maps to one service, use it.
4. Only fall back to a broader category or **General Agency Services** when no specific service matches or when the Brief spans multiple service categories.
5. If the match is ambiguous or the corpus is thin, surface the uncertainty in the Quote's \`assumptions\` or \`uncertainty\` fields rather than commit Propaganda to a scope it cannot support.

## Adding or Changing Services

Services are curated through the corpus admin routes:

- \`src/corpus/admin.ts\` exposes the admin API for creating and updating services.
- \`src/corpus/manager.ts\` handles persistence and regenerates embeddings for service matching.

Process:

1. An admin creates or updates a service via the corpus admin interface.
2. The manager persists the change and regenerates the service embedding.
3. This document is updated to reflect the new or changed service.

Do not add services to this file that are not also present in the database.
`
