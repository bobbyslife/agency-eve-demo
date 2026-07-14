/**
 * Request-scoped background work.
 *
 * Lets deep application code (e.g. the review publisher) hand a slow,
 * non-critical task off to the transport's `waitUntil` without threading that
 * handle through every function signature. The handler seeds the current
 * request's `waitUntil` via {@link withRequestBackground}; downstream code calls
 * {@link scheduleBackground}, which registers the task so the serverless
 * function stays alive until it settles — while the request/turn itself returns
 * immediately.
 *
 * When no scheduler is seeded (local dev, tests, or a transport that does not
 * expose `waitUntil`), {@link scheduleBackground} awaits the task inline so the
 * work still runs to completion. This makes the helper safe by construction: the
 * worst case is the previous, fully-synchronous behaviour.
 */

import { AsyncLocalStorage } from "node:async_hooks"

/** Registers a promise to keep the current request/function alive until it settles. */
export type WaitUntil = (task: Promise<unknown>) => void

const store = new AsyncLocalStorage<WaitUntil>()

/**
 * Run `fn` with `waitUntil` available to {@link scheduleBackground} for the
 * duration of its async call tree. The context propagates across `await`, so any
 * code reached from `fn` can schedule background work.
 */
export function withRequestBackground<T>(waitUntil: WaitUntil, fn: () => T): T {
  return store.run(waitUntil, fn)
}

/**
 * Hand a task off to run in the background.
 *
 * - With a request scheduler seeded: registers the task on `waitUntil` and
 *   returns immediately, so the caller's turn finishes without waiting.
 * - Without one: awaits the task inline so it still completes.
 */
export async function scheduleBackground(task: Promise<unknown>): Promise<void> {
  const waitUntil = store.getStore()
  if (waitUntil) {
    waitUntil(task)
    return
  }
  await task
}
