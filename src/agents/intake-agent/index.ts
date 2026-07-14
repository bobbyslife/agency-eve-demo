/**
 * Intake Agent — Eve-facing entry points.
 *
 * This module re-exports the typed intake functions used by handlers and Eve
 * tools. The concrete Slack and lifecycle wiring lives in `src/handlers/`,
 * while the reasoning logic lives in `src/intake/`.
 */

export { handleMention } from "../../handlers/mention"
export { handleThreadReply } from "../../handlers/thread-reply"
export {
  type IntakeAgentDependencies,
  type IntakeAgentResult,
  type RunIntakeInput,
  resolveIntakeMode,
  runIntake,
} from "../../intake/agent"
export { buildIntakeContext, type IntakeContext, type ThreadMessage } from "../../intake/context"
export {
  createIntakeLlm,
  type IntakeLlm,
  LEAN_INTAKE_FIELDS,
  missingFields,
  type PartialBrief,
  type QuestionResult,
  type SummaryResult,
} from "../../intake/questions"
