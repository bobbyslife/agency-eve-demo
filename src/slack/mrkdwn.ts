/**
 * Convert GitHub-Flavored Markdown to Slack mrkdwn.
 *
 * Slack's `chat.postMessage` `text` field expects mrkdwn, where bold is `*text*`,
 * strikethrough is `~text~`, and links are `<url|label>`. The LLM outputs standard
 * Markdown (`**text**`, `~~text~~`, `[label](url)`), so we normalise it before
 * delivery. Code spans and fenced blocks are left untouched.
 */

const CODE_FENCE_OR_INLINE_RE = /```[\s\S]*?```|`[^`\n]+`/gu

interface TextSegment {
  readonly kind: "text" | "code"
  readonly text: string
}

function splitCodeSegments(input: string): TextSegment[] {
  const segments: TextSegment[] = []
  let lastIndex = 0

  for (const match of input.matchAll(CODE_FENCE_OR_INLINE_RE)) {
    const index = match.index ?? 0
    if (index > lastIndex) {
      segments.push({ kind: "text", text: input.slice(lastIndex, index) })
    }
    segments.push({ kind: "code", text: match[0] })
    lastIndex = index + match[0].length
  }

  if (lastIndex < input.length) {
    segments.push({ kind: "text", text: input.slice(lastIndex) })
  }

  return segments
}

function convertInlineMarkdown(input: string): string {
  let text = input
  text = text.replace(/\*\*([^*\n]+)\*\*/gu, "*$1*")
  text = text.replace(/__([^_\n]+)__/gu, "*$1*")
  text = text.replace(/~~([^~\n]+)~~/gu, "~$1~")
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/gu, "<$2|$1>")
  return text
}

export function markdownToMrkdwn(input: string): string {
  return splitCodeSegments(input)
    .map((segment) =>
      segment.kind === "code" ? segment.text : convertInlineMarkdown(segment.text),
    )
    .join("")
}
