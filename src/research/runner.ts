/**
 * Bounded Research Pass runner.
 *
 * Runs external research for a bounded list of topics, scores the findings,
 * stores sourced notes linked to the Request, and records an audit entry.
 * Research Notes are never merged into the Brief; they remain separate so that
 * external assumptions are not treated as client-confirmed facts.
 */

import { eq } from "drizzle-orm"
import { log } from "../audit/logger"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import { NotFoundError, ValidationError } from "../shared/errors"
import type { RequestId, ResearchNote } from "../shared/types"
import { scoreFinding } from "./scoring"
import { createResearchSource, type ResearchSource } from "./sources"

export interface ResearchTopic {
  readonly topic: string
  readonly query: string
}

export interface ResearchPassDeps {
  readonly source: ResearchSource
  readonly saveNotes: (
    requestId: RequestId,
    notes: ReadonlyArray<Omit<ResearchNote, "id" | "createdAt">>,
  ) => Promise<ReadonlyArray<ResearchNote>>
  readonly audit: (
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Readonly<Record<string, unknown>>,
  ) => Promise<void>
}

/**
 * Run a bounded Research Pass for the given Request and topics.
 *
 * @returns Stored Research Notes, one per scored finding.
 */
export async function runResearchPass(
  requestId: RequestId,
  topics: ReadonlyArray<ResearchTopic>,
  deps: Partial<ResearchPassDeps> = {},
): Promise<ReadonlyArray<ResearchNote>> {
  if (topics.length === 0) {
    throw new ValidationError("topics", "At least one research topic is required")
  }

  for (const topic of topics) {
    if (!topic.topic.trim() || !topic.query.trim()) {
      throw new ValidationError("topic", "Each topic must have a non-empty topic name and query")
    }
  }

  const source = deps.source ?? createResearchSource()

  const notesToSave: Omit<ResearchNote, "id" | "createdAt">[] = []

  for (const { topic, query } of topics) {
    const rawResults = await source.search(query, topic)

    for (const result of rawResults) {
      const scored = scoreFinding(result)
      notesToSave.push({
        requestId,
        topic: scored.topic,
        finding: scored.finding,
        url: scored.url,
        confidence: scored.confidence,
      })
    }
  }

  const saveNotes = deps.saveNotes ?? defaultSaveNotes
  const saved = await saveNotes(requestId, notesToSave)

  const audit = deps.audit ?? defaultAudit
  await audit("system:research", "research.pass.completed", "request", requestId, {
    topicCount: topics.length,
    findingCount: saved.length,
    topics: topics.map((t) => t.topic),
  })

  return saved
}

async function defaultSaveNotes(
  requestId: RequestId,
  notes: ReadonlyArray<Omit<ResearchNote, "id" | "createdAt">>,
): Promise<ReadonlyArray<ResearchNote>> {
  const db = getDb()

  const request = await db
    .select({ id: schema.requests.id })
    .from(schema.requests)
    .where(eq(schema.requests.id, requestId as string))
    .limit(1)

  if (!request[0]) {
    throw new NotFoundError("Request", requestId)
  }

  if (notes.length === 0) {
    return []
  }

  const rows = notes.map((note) => ({
    requestId: requestId as string,
    topic: note.topic,
    finding: note.finding,
    url: note.url ?? null,
    confidence: note.confidence,
  }))

  const inserted = await db.insert(schema.researchNotes).values(rows).returning()

  return inserted.map((row) => {
    const note: ResearchNote = {
      id: row.id,
      requestId: row.requestId as RequestId,
      topic: row.topic,
      finding: row.finding,
      confidence: row.confidence,
      createdAt: row.createdAt,
    }
    if (row.url) {
      return { ...note, url: row.url }
    }
    return note
  })
}

async function defaultAudit(
  actor: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata?: Readonly<Record<string, unknown>>,
): Promise<void> {
  await log(actor, action, targetType, targetId, metadata)
}
