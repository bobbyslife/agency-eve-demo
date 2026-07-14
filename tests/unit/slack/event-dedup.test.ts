import { describe, expect, it } from "vitest"
import { claimEvent, type EventDedupStore } from "../../../src/slack/event-dedup"

/**
 * In-memory {@link EventDedupStore} for unit tests.
 *
 * `claim` mirrors the production Drizzle store's unique-insert semantics: a Set
 * stands in for the `event_id` primary key, so the first claim of an id wins and
 * every later claim of the same id loses.
 */
function createFakeEventDedupStore(): { store: EventDedupStore; seen: Set<string> } {
  const seen = new Set<string>()
  const store: EventDedupStore = {
    async claim(eventId: string): Promise<boolean> {
      if (seen.has(eventId)) {
        return false
      }
      seen.add(eventId)
      return true
    },
  }
  return { store, seen }
}

describe("claimEvent", () => {
  it("returns true on the first delivery of an event", async () => {
    const { store } = createFakeEventDedupStore()
    expect(await claimEvent("Ev-1", store)).toBe(true)
  })

  it("returns false on a duplicate delivery of the same event", async () => {
    const { store } = createFakeEventDedupStore()
    expect(await claimEvent("Ev-1", store)).toBe(true)
    expect(await claimEvent("Ev-1", store)).toBe(false)
  })

  it("claims distinct event ids independently", async () => {
    const { store, seen } = createFakeEventDedupStore()
    expect(await claimEvent("Ev-1", store)).toBe(true)
    expect(await claimEvent("Ev-2", store)).toBe(true)
    expect(seen).toEqual(new Set(["Ev-1", "Ev-2"]))
  })
})
