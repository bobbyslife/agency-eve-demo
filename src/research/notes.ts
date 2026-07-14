/**
 * Read access to stored Research Notes.
 *
 * Research Notes are written by the Research Pass runner and kept separate from
 * the Brief (external assumptions are never treated as client-confirmed facts).
 * Readers here surface them for prompt enrichment — the intake follow-up
 * question and the Quote draft — where they are always labelled as unverified.
 */

import { desc, eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { RequestId, ResearchNote } from "../shared/types"

/**
 * Load all Research Notes for a Request, newest first.
 */
export async function findResearchNotesByRequestId(
  requestId: RequestId,
): Promise<readonly ResearchNote[]> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.researchNotes)
    .where(eq(schema.researchNotes.requestId, requestId as string))
    .orderBy(desc(schema.researchNotes.createdAt))

  return rows.map((row) => {
    const note: ResearchNote = {
      id: row.id,
      requestId: row.requestId as RequestId,
      topic: row.topic,
      finding: row.finding,
      confidence: row.confidence,
      createdAt: row.createdAt,
    }
    return row.url ? { ...note, url: row.url } : note
  })
}
