/**
 * Brief persistence.
 *
 * Saves confirmed Briefs to the database and reads them back. The decision of
 * whether a client reply confirms or corrects the played-back Brief is owned by
 * the intake summary LLM (`generateSummary` → `confirmed` in ./questions), not
 * a keyword parser here.
 */

import { eq } from "drizzle-orm"
import { getDb } from "../db/client"
import * as schema from "../db/schema"
import type { Brief, RequestId } from "../shared/types"
import { BriefId as makeBriefId } from "../shared/types"
import type { PartialBrief } from "./questions"

export interface SaveConfirmedBriefResult {
  /** The confirmed Brief, either freshly inserted or already present. */
  readonly brief: Brief
  /** `true` when this call won the insert race; `false` if the Brief already existed. */
  readonly isNew: boolean
}

/**
 * Result of persisting a confirmed Brief.
 */
export interface SaveConfirmedBriefResult {
  readonly brief: Brief
  readonly isNew: boolean
}

/**
 * Persist a confirmed Brief linked to the Request, or return the existing one.
 */
export async function saveConfirmedBrief(
  requestId: RequestId,
  partialBrief: PartialBrief,
): Promise<SaveConfirmedBriefResult> {
  const db = getDb()
  const now = new Date()

  const rows = await db
    .insert(schema.briefs)
    .values({
      requestId: requestId as string,
      goal: partialBrief.goal ?? null,
      serviceCategory: partialBrief.serviceCategory ?? null,
      deliverables: partialBrief.deliverables ?? null,
      deadline: partialBrief.deadline ?? null,
      budgetSignal: partialBrief.budgetSignal ?? null,
      references: partialBrief.references ? [...partialBrief.references] : [],
      constraints: partialBrief.constraints ? [...partialBrief.constraints] : [],
      confirmedAt: now,
    })
    .onConflictDoNothing({ target: schema.briefs.requestId })
    .returning()

  const row = rows[0]
  if (row) {
    return { brief: rowToBrief(row), isNew: true }
  }

  const existing = await findBriefByRequestId(requestId)
  if (!existing) {
    throw new Error("Failed to save Brief")
  }
  return { brief: existing, isNew: false }
}

/**
 * Find a confirmed Brief by its Request id, if one exists.
 */
export async function findBriefByRequestId(requestId: RequestId): Promise<Brief | undefined> {
  const db = getDb()

  const rows = await db
    .select()
    .from(schema.briefs)
    .where(eq(schema.briefs.requestId, requestId as string))
    .limit(1)

  const row = rows[0]
  return row ? rowToBrief(row) : undefined
}

function rowToBrief(row: {
  id: string
  requestId: string
  goal: string | null
  serviceCategory: string | null
  deliverables: string | null
  deadline: string | null
  budgetSignal: string | null
  references: unknown
  constraints: unknown
  confirmedAt: Date | null
  createdAt: Date
  updatedAt: Date
}): Brief {
  const references = normaliseStringArray(row.references)
  const constraints = normaliseStringArray(row.constraints)

  return {
    id: makeBriefId(row.id),
    requestId: row.requestId as RequestId,
    ...(row.goal !== null ? { goal: row.goal } : {}),
    ...(row.serviceCategory !== null ? { serviceCategory: row.serviceCategory } : {}),
    ...(row.deliverables !== null ? { deliverables: row.deliverables } : {}),
    ...(row.deadline !== null ? { deadline: row.deadline } : {}),
    ...(row.budgetSignal !== null ? { budgetSignal: row.budgetSignal } : {}),
    ...(references !== undefined ? { references } : {}),
    ...(constraints !== undefined ? { constraints } : {}),
    ...(row.confirmedAt !== null ? { confirmedAt: row.confirmedAt } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function normaliseStringArray(value: unknown): readonly string[] | undefined {
  if (Array.isArray(value)) {
    const strings = value.filter((item): item is string => typeof item === "string")
    if (strings.length > 0) {
      return strings
    }
  }
  return undefined
}
