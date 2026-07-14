# Agency

Agency is a Slack-native concierge that turns a client's informal project request into a structured brief and quote for Propaganda to review and send back to the client.

## Language

**Client**:
An organization that asks Agency for help sourcing work.
_Avoid_: customer, account

**Client Workspace**:
The Slack workspace owned by a **Client** where the client-facing Agency bot is installed.
_Avoid_: external Slack, customer Slack

**Propaganda Workspace**:
Propaganda's internal Slack workspace where requests are reviewed before any client-facing follow-up is sent.
_Avoid_: internal Slack

**Request**:
A client's expressed need for a project, service, or team that Agency should help clarify and route.
_Avoid_: task, ticket, job

**Brief**:
A structured description of a **Request** that is complete enough for review, quoting, and partner matching.
_Avoid_: spec, PRD

**Quote**:
A vendor-approved estimate of scope, timeline, price, and assumptions for a **Brief**.
_Avoid_: bid, proposal, pricing guess

**Vendor**:
An organization that can provide **Quotes** for a **Brief** through Agency. Propaganda is the default vendor; additional vendors may be invited to quote on a request.
_Avoid_: partner, supplier, contractor

**Vendor Service**:
A **Service** offered by a specific **Vendor**. Used to match a **Brief** to the vendors that can fulfil it.
_Avoid_: capability, offering

**Past Quote**:
A previously approved **Quote** that can guide future pricing, timeline, and assumption patterns.
_Avoid_: old proposal, pricing example

**Propaganda Admin**:
A person in the **Propaganda Workspace** who reviews a **Brief** and approves the **Quote** before the client sees it.
_Avoid_: internal user, reviewer

**Service**:
A type of work Propaganda can offer to a **Client**.
_Avoid_: thing we do, capability

**Partner**:
A vetted person, studio, agency, or operator in Propaganda's circle who may be suitable to fulfil a **Request**.
_Avoid_: vendor, supplier, contractor

**Client Memory**:
Persistent knowledge about a **Client** that helps Agency understand future requests without starting from scratch.
_Avoid_: chat history, context dump

**Onboarding Scan**:
A lightweight enrichment pass during setup that creates initial **Client Memory** from limited Slack context and external company research.
_Avoid_: full Slack dump, scraping, crawl

**Research Pass**:
A bounded investigation during intake that helps Agency understand unfamiliar tools, trends, competitors, constraints, or deliverables in a **Request**.
_Avoid_: deep dive, browsing, background research

## Relationships

- A **Client** owns one or more **Client Workspaces**.
- A **Request** starts in a **Client Workspace** and is reviewed in the **Propaganda Workspace**.
- A **Request** becomes a **Brief** once Agency has enough context.
- A **Brief** receives one or more **Quotes** from the **Vendors** that can fulfil it.
- A **Vendor Service** helps match a **Brief** to the **Vendors** that can provide a **Quote**.
- A **Propaganda Admin** reviews all **Quotes** before any client-facing recommendation is sent.
- A **Client Memory** belongs to exactly one **Client**.
- An **Onboarding Scan** creates initial **Client Memory** before the first **Request**.
- A **Research Pass** can inform the questions Agency asks before a **Request** becomes a **Brief**.
- A **Partner** is optional and secondary to Propaganda being hired.

## Example dialogue

> **Dev:** "If a client asks Agency for help, are we trying to return three partner options?"
> **Domain expert:** "No — the primary goal is for Propaganda to be hired. Agency creates the **Brief**, drafts a **Quote** from Propaganda's **Services** and past quotes, then Propaganda reviews it before the client sees it."

## Flagged ambiguities

- "Slack" was used to mean both the client's Slack and Propaganda's internal Slack — resolved: these are **Client Workspace** and **Propaganda Workspace**.
- "partners" was initially central to the flow — resolved: **Partners** are optional and secondary; the main client-facing output is a Propaganda-reviewed **Quote**.
- "scan" could mean exhaustive Slack ingestion or lightweight onboarding enrichment — resolved: **Onboarding Scan** is lightweight and should not dump a Client Workspace wholesale.
