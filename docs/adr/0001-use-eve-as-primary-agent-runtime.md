# Use Eve as the primary agent runtime

Agency will use Vercel Eve as the primary runtime for Slack channels, subagents, durable workflows, database tools, and human approval gates. Claude models can still power agent reasoning through the model layer, but Claude Managed Agents will not own the main conversation/session lifecycle unless a later workflow specifically needs Anthropic-managed sandboxes.
