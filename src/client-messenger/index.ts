/**
 * Client Messenger.
 *
 * Sends the approved client-facing next-step message to the original client
 * thread and routes follow-up questions to the right agent.
 *
 * This is the public entry point for Slice F. Downstream code should import
 * from here rather than from the internal delivery/follow-up modules.
 */

export type { DeliverApprovedMessageDeps, DeliverApprovedMessageInput } from "./deliver"
export { deliverApprovedMessage } from "./deliver"
export type { ClientFollowUpDeps, ClientFollowUpInput } from "./followup"
export { routeClientFollowUp } from "./followup"
