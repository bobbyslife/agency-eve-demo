/**
 * Channel welcome message.
 *
 * When Agency is added to a channel in an org that has not yet completed
 * onboarding, we post a one-time welcome that explains what Agency is and how to
 * use it. This runs off the `member_joined_channel` event for the bot's own user
 * id (see `agent/channels/slack-self-hosted.ts`), so it fires exactly when a
 * teammate invites the app into a channel.
 *
 * The onboarding gate keeps the welcome out of channels for orgs that already
 * know the product: once an org finishes onboarding, adding the bot to further
 * channels stays quiet.
 */

import type { KnownBlock } from "@slack/types"
import { getClientOnboardingStatus } from "../clients/onboarding"
import { type ResolvedWorkspace, resolveClientWorkspace } from "../handlers/mention"
import { type CreateRequestInput, createRequest } from "../lifecycle/manager"
import type { ClientId, RequestId, WorkspaceId } from "../shared/types"
import { WorkspaceId as makeWorkspaceId } from "../shared/types"
import type { SlackInstallation } from "./installation-store"
import { postMessage } from "./messenger"

/**
 * Plain-text fallback for the welcome, shown by Slack clients that can't render
 * Block Kit (notifications, screen readers). Mirrors the block copy.
 */
export const WELCOME_FALLBACK_TEXT =
  "👋 Agency here — tag me in this channel and tell me what you need made, and I'll turn it into real quotes from vetted agencies."

/**
 * Build the welcome message shown when Agency joins a channel.
 *
 * `botUserId` renders a clickable `@Agency` mention so the "tag me" instruction
 * is something the reader can copy directly. When `inviterUserId` is known, the
 * kickoff tags the person who added Agency and asks them to reply in this thread
 * to start onboarding right here in the channel.
 */
export function buildWelcomeBlocks(botUserId: string, inviterUserId?: string): KnownBlock[] {
  const mention = `<@${botUserId}>`
  const kickoff = inviterUserId
    ? `<@${inviterUserId}> — to get set up, reply in this thread and tell me a bit about your company. I'll take it from there.`
    : `To get set up, reply in this thread and tell me a bit about your company. I'll take it from there.`
  return [
    {
      type: "header",
      text: { type: "plain_text", text: "👋 Meet Agency", emoji: true },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `Hi team! I'm *Agency* — your in-house creative producer, right here in Slack. Tell me what you need made and I'll turn it into real quotes from vetted agencies.`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          "*How it works*",
          `1. *Tag me* — ${mention} and describe the work (a launch video, a rebrand, a landing page…).`,
          "2. *I'll ask a few sharp questions* to pin down scope, timeline, and budget — no vague briefs.",
          "3. *I brief multiple agencies* and come back with *three quote options* for your team to choose from.",
        ].join("\n"),
      },
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: kickoff },
    },
  ]
}

export interface ChannelWelcomeInput {
  /** Slack team id (`T…`) of the org the bot was added within. */
  readonly teamId: string
  /** Channel the bot was just added to. */
  readonly channelId: string
  /** The teammate who added Agency, tagged in the welcome and set as requester. */
  readonly inviterUserId?: string
  /** The resolved install, for the bot user id (mention) and bot token. */
  readonly install: SlackInstallation
}

export interface ChannelWelcomeDeps {
  readonly resolveClientWorkspace: (slackWorkspaceId: WorkspaceId) => Promise<ResolvedWorkspace>
  readonly getOnboardingStatus: (clientId: ClientId) => Promise<boolean>
  readonly postMessage: (options: {
    readonly channelId: string
    readonly text?: string
    readonly blocks?: KnownBlock[]
    readonly token?: string
  }) => Promise<{ readonly messageId?: string }>
  readonly createRequest: (input: CreateRequestInput) => Promise<RequestId>
}

const defaultDeps: ChannelWelcomeDeps = {
  resolveClientWorkspace: (slackWorkspaceId) => resolveClientWorkspace(slackWorkspaceId),
  getOnboardingStatus: getClientOnboardingStatus,
  postMessage,
  createRequest,
}

/**
 * Post the welcome message and kick off onboarding if the org has not finished it.
 *
 * Resolves (creating on first contact) the Client for the Slack team, reads its
 * onboarding status, and — only while onboarding is still pending — posts the
 * welcome into the channel with the workspace's own bot token, tagging the
 * inviter. It then anchors a Request on the welcome message's thread so the
 * inviter's in-thread reply flows into the onboarding conversation (see
 * `runChannelIntake`) instead of being dropped. A completed onboarding is a
 * no-op, so re-adding the bot to channels stays quiet once the org knows the
 * product.
 */
export async function sendChannelWelcomeIfOnboardingPending(
  input: ChannelWelcomeInput,
  deps: ChannelWelcomeDeps = defaultDeps,
): Promise<void> {
  const resolved = await deps.resolveClientWorkspace(makeWorkspaceId(input.teamId))
  const onboardingCompleted = await deps.getOnboardingStatus(resolved.clientId)
  if (onboardingCompleted) {
    return
  }

  const posted = await deps.postMessage({
    channelId: input.channelId,
    text: WELCOME_FALLBACK_TEXT,
    blocks: buildWelcomeBlocks(input.install.botUserId, input.inviterUserId),
    token: input.install.botToken,
  })

  // Anchor the onboarding conversation on the welcome message's thread so the
  // inviter's in-thread reply resolves back to onboarding. Skip silently if we
  // did not get a message ts back (the welcome still posted).
  const threadTs = posted?.messageId
  if (!threadTs) {
    return
  }

  await deps.createRequest({
    workspaceId: resolved.workspaceId,
    channelId: input.channelId,
    threadId: threadTs,
    userId: input.inviterUserId ?? "system:welcome",
    text: input.inviterUserId
      ? `<@${input.inviterUserId}> added Agency to the channel`
      : "Agency added to the channel",
  })
}
