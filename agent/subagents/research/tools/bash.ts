import { disableTool } from "eve/tools"

// The research subagent does read-only web research; it has no reason to run
// shell commands. Removing bash shrinks its blast radius in the sandbox.
export default disableTool()
