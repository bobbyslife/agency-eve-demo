# Memory Agent

The Memory Agent owns Client Memory and the install-time Onboarding Scan.

## Responsibilities

- Run a lightweight Onboarding Scan when Agency is installed in a Client
  Workspace. The scan derives a candidate Client identity from Slack workspace
  metadata, runs bounded external company research, and stores initial memory.
- Mark auto-derived Clients as `needsVerification` so a Propaganda Admin can
  correct the identity before quoting.
- Retrieve relevance-bounded memory snippets for the Intake Agent.
- Record confirmed facts from conversation as attributable memory.

## Files

- `tools.ts` — callable tools for memory retrieval, onboarding scans, and
  recording confirmed facts.
- Core persistence lives in `src/memory/store.ts`, `src/memory/embeddings.ts`,
  `src/memory/onboarding.ts`, and `src/memory/research.ts`.

## Usage from an Eve agent

```typescript
import { retrieveMemory, recordConfirmedMemory, runOnboardingScan } from "../agents/memory-agent/tools"

const snippets = await retrieveMemory({ clientId, query: "budget", limit: 3 })
const memoryId = await recordConfirmedMemory({ clientId, content: "Budget ceiling is $50k.", source: "conversation.confirmed" })
const result = await runOnboardingScan({ slackWorkspaceId: "T123", slackTeamName: "Acme", installedByUserId: "U123" })
```

## Constraints

- The Onboarding Scan uses only workspace metadata and external research.
- It never dumps full Slack channel history.
- Memory updates require source attribution.
