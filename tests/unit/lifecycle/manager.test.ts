import { describe, expect, it } from "vitest"
import { createLifecycleManager, isValidTransition } from "../../../src/lifecycle/manager"
import {
  ConflictError,
  InvalidStateTransitionError,
  NotFoundError,
} from "../../../src/shared/errors"
import type { Request } from "../../../src/shared/types"
import { RequestId, WorkspaceId } from "../../../src/shared/types"
import { createFakeStore, makeTestIds } from "../../helpers/fake-store"

describe("Request Lifecycle Manager", () => {
  describe("isValidTransition", () => {
    it("allows Mentioned → Clarifying", () => {
      expect(isValidTransition("Mentioned", "Clarifying")).toBe(true)
    })

    it("forbids Mentioned → ApprovedNextStep", () => {
      expect(isValidTransition("Mentioned", "ApprovedNextStep")).toBe(false)
    })

    it("considers same-status transitions valid", () => {
      expect(isValidTransition("BriefConfirmed", "BriefConfirmed")).toBe(true)
    })

    it("allows a mid-clarification research round trip (Clarifying → Researching → Clarifying)", () => {
      expect(isValidTransition("Clarifying", "Researching")).toBe(true)
      expect(isValidTransition("Researching", "Clarifying")).toBe(true)
    })

    it("forbids transitions out of Closed", () => {
      expect(isValidTransition("Closed", "Mentioned")).toBe(false)
    })
  })

  describe("createRequest", () => {
    it("creates a Request in Mentioned status", async () => {
      const { store, requests } = createFakeStore()
      const { createRequest } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello Agency",
      })

      expect(requestId).toBe(RequestId("req-1"))
      expect(requests).toHaveLength(1)
      expect(requests[0]?.status).toBe("Mentioned")
      expect(requests[0]?.workspaceId).toBe(ids.workspaceId)
      expect(requests[0]?.channelId).toBe(ids.channelId)
      expect(requests[0]?.threadId).toBe(ids.threadId)
    })

    it("records a request.created audit entry", async () => {
      const { store, activities } = createFakeStore()
      const { createRequest } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello Agency",
      })

      expect(activities).toHaveLength(1)
      expect(activities[0]).toMatchObject({
        actor: ids.userId,
        action: "request.created",
        targetType: "request",
        targetId: requestId,
      })
      expect(activities[0]?.metadata).toMatchObject({ text: "hello Agency" })
    })

    it("stores optional resumption context", async () => {
      const { store, requests } = createFakeStore()
      const { createRequest } = createLifecycleManager(store)
      const ids = makeTestIds()

      await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello Agency",
        context: { step: "intake", messageTs: "123.456" },
      })

      expect(requests[0]?.context).toEqual({ step: "intake", messageTs: "123.456" })
    })

    it("rejects a duplicate thread with ConflictError", async () => {
      const { store } = createFakeStore()
      const { createRequest } = createLifecycleManager(store)
      const ids = makeTestIds()

      await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "first mention",
      })

      await expect(
        createRequest({
          workspaceId: ids.workspaceId,
          channelId: ids.channelId,
          threadId: ids.threadId,
          userId: ids.userId,
          text: "second mention",
        }),
      ).rejects.toBeInstanceOf(ConflictError)
    })
  })

  describe("transition", () => {
    it("applies a valid transition and updates status", async () => {
      const { store, requests } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
        note: "Starting intake",
      })

      expect(requests[0]?.status).toBe("Clarifying")
      expect(requests[0]?.updatedAt.getTime()).toBeGreaterThanOrEqual(
        requests[0]?.createdAt.getTime() ?? 0,
      )
    })

    it("writes a request.transition audit entry", async () => {
      const { store, activities } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
        note: "Starting intake",
      })

      const transitionActivities = activities.filter((a) => a.action === "request.transition")
      expect(transitionActivities).toHaveLength(1)
      expect(transitionActivities[0]).toMatchObject({
        actor: "system",
        action: "request.transition",
        targetType: "request",
        targetId: requestId,
      })
      expect(transitionActivities[0]?.metadata).toMatchObject({
        from: "Mentioned",
        to: "Clarifying",
        note: "Starting intake",
      })
    })

    it("rejects an invalid transition with InvalidStateTransitionError", async () => {
      const { store } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      await expect(
        transition({
          requestId,
          from: "Mentioned",
          to: "ApprovedNextStep",
          actor: "system",
        }),
      ).rejects.toBeInstanceOf(InvalidStateTransitionError)
    })

    it("rejects when current status does not match expected from", async () => {
      const { store } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
      })

      await expect(
        transition({
          requestId,
          from: "Mentioned",
          to: "BriefConfirmed",
          actor: "system",
        }),
      ).rejects.toBeInstanceOf(InvalidStateTransitionError)
    })

    it("is idempotent when re-applying an already-applied transition", async () => {
      const { store, requests, activities } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
      })
      const statusAfterFirst = requests[0]?.status
      const activityCountAfterFirst = activities.length

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
      })

      expect(requests[0]?.status).toBe(statusAfterFirst)
      expect(activities.length).toBe(activityCountAfterFirst)
    })

    it("allows same-status transitions as no-ops", async () => {
      const { store, requests, activities } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      const before = requests[0]?.updatedAt
      await transition({
        requestId,
        from: "Mentioned",
        to: "Mentioned",
        actor: "system",
      })

      expect(requests[0]?.status).toBe("Mentioned")
      expect(requests[0]?.updatedAt).toEqual(before)
      expect(activities.filter((a) => a.action === "request.transition")).toHaveLength(0)
    })

    it("rejects a transition for a non-existent Request", async () => {
      const { store } = createFakeStore()
      const { transition } = createLifecycleManager(store)

      await expect(
        transition({
          requestId: RequestId("req-does-not-exist"),
          from: "Mentioned",
          to: "Clarifying",
          actor: "system",
        }),
      ).rejects.toBeInstanceOf(NotFoundError)
    })
  })

  describe("getRequestByThread", () => {
    it("returns the current Request state by thread coordinates", async () => {
      const { store } = createFakeStore()
      const { createRequest, getRequestByThread } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      const found = await getRequestByThread(ids.workspaceId, ids.channelId, ids.threadId)

      expect(found).not.toBeUndefined()
      expect(found?.id).toBe(requestId)
      expect(found?.status).toBe("Mentioned")
    })

    it("returns undefined when no Request matches the thread", async () => {
      const { store } = createFakeStore()
      const { getRequestByThread } = createLifecycleManager(store)

      const found = await getRequestByThread(WorkspaceId("W-other"), "C-other", "T-other")

      expect(found).toBeUndefined()
    })
  })

  describe("resumeRequest", () => {
    it("returns status and latest context for Eve to resume", async () => {
      const { store } = createFakeStore()
      const { createRequest, transition, resumeRequest } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
        context: { step: "intake" },
      })

      await transition({
        requestId,
        from: "Mentioned",
        to: "Clarifying",
        actor: "system",
      })

      const resumed = await resumeRequest(requestId)

      expect(resumed.requestId).toBe(requestId)
      expect(resumed.status).toBe("Clarifying")
      expect(resumed.context).toEqual({ step: "intake" })
      expect(resumed.workspaceId).toBe(ids.workspaceId)
      expect(resumed.channelId).toBe(ids.channelId)
      expect(resumed.threadId).toBe(ids.threadId)
    })

    it("throws NotFoundError for a missing Request", async () => {
      const { store } = createFakeStore()
      const { resumeRequest } = createLifecycleManager(store)

      await expect(resumeRequest(RequestId("req-missing"))).rejects.toBeInstanceOf(NotFoundError)
    })
  })

  describe("full lifecycle walk", () => {
    it("moves a Request from Mentioned through to Closed", async () => {
      const { store, requests, activities } = createFakeStore()
      const { createRequest, transition } = createLifecycleManager(store)
      const ids = makeTestIds()

      const requestId = await createRequest({
        workspaceId: ids.workspaceId,
        channelId: ids.channelId,
        threadId: ids.threadId,
        userId: ids.userId,
        text: "hello",
      })

      const path: [string, string][] = [
        ["Mentioned", "Clarifying"],
        ["Clarifying", "BriefConfirmed"],
        ["BriefConfirmed", "DraftingQuote"],
        ["DraftingQuote", "InternalReview"],
        ["InternalReview", "ApprovedNextStep"],
        ["ApprovedNextStep", "SentToClient"],
        ["SentToClient", "Closed"],
      ]

      for (const [from, to] of path) {
        await transition({
          requestId,
          from: from as Request["status"],
          to: to as Request["status"],
          actor: "system",
        })
      }

      expect(requests[0]?.status).toBe("Closed")
      expect(activities.filter((a) => a.action === "request.transition")).toHaveLength(path.length)
    })
  })
})
