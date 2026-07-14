import { disableTool } from "eve/tools"

// Research runs as a headless backend task with no human on the other end.
// Disabling ask_question prevents the model from stalling the pass waiting for
// an answer that will never come; if it lacks information it must return the
// findings it has (or an empty list).
export default disableTool()
