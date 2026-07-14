import { describe, expect, it, vi } from "vitest"
import {
  type ThreadLockKey,
  type ThreadLockStore,
  withThreadTurnLock,
} from "../../../src/slack/thread-lock"

const KEY: ThreadLockKey = {
  slackTeamId: "T-CLIENT",
  channelId: "C-REQUESTS",
  threadId: "1710000000.000100",
}

/** In-memory lease honouring the acquire-if-expired contract, no real clock. */
function makeStore(initiallyHeld = false): ThreadLockStore & { held: () => boolean } {
  let held = initiallyHeld
  return {
    acquire: vi.fn(async () => {
      if (held) return false
      held = true
      return true
    }),
    release: vi.fn(async () => {
      held = false
    }),
    held: () => held,
  }
}

const instantSleep = { pollIntervalMs: 1, waitBudgetMs: 10, sleep: async () => {} }

describe("withThreadTurnLock", () => {
  it("acquires, runs the turn, and releases", async () => {
    const store = makeStore()
    const turn = vi.fn().mockResolvedValue("reply")

    const result = await withThreadTurnLock(KEY, turn, store, instantSleep)

    expect(result).toBe("reply")
    expect(turn).toHaveBeenCalledTimes(1)
    expect(store.held()).toBe(false)
  })

  it("releases the lease even when the turn throws", async () => {
    const store = makeStore()

    await expect(
      withThreadTurnLock(KEY, () => Promise.reject(new Error("LLM down")), store, instantSleep),
    ).rejects.toThrow("LLM down")

    expect(store.held()).toBe(false)
  })

  it("serialises two concurrent turns on the same thread", async () => {
    const store = makeStore()
    const order: string[] = []
    let releaseFirst: () => void = () => {}
    const firstTurnDone = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const first = withThreadTurnLock(
      KEY,
      async () => {
        order.push("first-start")
        await firstTurnDone
        order.push("first-end")
      },
      store,
      { pollIntervalMs: 1, waitBudgetMs: 1000, sleep: () => new Promise((r) => setTimeout(r, 1)) },
    )
    const second = withThreadTurnLock(
      KEY,
      async () => {
        order.push("second-start")
      },
      store,
      { pollIntervalMs: 1, waitBudgetMs: 1000, sleep: () => new Promise((r) => setTimeout(r, 1)) },
    )

    // Give the second turn time to start polling, then let the first finish.
    await new Promise((r) => setTimeout(r, 5))
    expect(order).toEqual(["first-start"])
    releaseFirst()
    await Promise.all([first, second])

    expect(order).toEqual(["first-start", "first-end", "second-start"])
  })

  it("runs the turn unlocked (never drops it) when the wait budget is exhausted", async () => {
    const store = makeStore(true) // wedged holder that never releases
    const turn = vi.fn().mockResolvedValue("still replied")

    const result = await withThreadTurnLock(KEY, turn, store, instantSleep)

    expect(result).toBe("still replied")
    expect(turn).toHaveBeenCalledTimes(1)
    // The unlocked path must not release someone else's lease.
    expect(store.release).not.toHaveBeenCalled()
  })

  it("fails open when the store errors (e.g. table not yet migrated)", async () => {
    const store = makeStore()
    store.acquire = vi.fn().mockRejectedValue(new Error('relation "thread_turn_locks" missing'))
    const turn = vi.fn().mockResolvedValue("still replied")

    await expect(withThreadTurnLock(KEY, turn, store, instantSleep)).resolves.toBe("still replied")
    expect(store.release).not.toHaveBeenCalled()
  })

  it("survives a failed release (lease self-heals via TTL)", async () => {
    const store = makeStore()
    store.release = vi.fn().mockRejectedValue(new Error("db gone"))

    await expect(withThreadTurnLock(KEY, async () => "ok", store, instantSleep)).resolves.toBe("ok")
  })
})
