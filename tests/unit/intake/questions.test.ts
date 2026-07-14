import { describe, expect, it } from "vitest"
import {
  AGENCY_IDENTITY_PROMPT,
  BUDGET_SIGNAL_PROMPT,
  PROPAGANDA_HOUSE_VOICE_PROMPT,
  questionSystemPrompt,
} from "../../../src/intake/prompts"
import type { PartialBrief } from "../../../src/intake/questions"
import {
  LEAN_INTAKE_FIELDS,
  materializeDeferrals,
  missingFields,
  normalizeClientText,
  unresolvedFields,
} from "../../../src/intake/questions"

describe("normalizeClientText", () => {
  it("converts literal backslash-n into real newlines", () => {
    const input = "Here's what I'm hearing:\\n- Project: launch\\n- Timeline: July 20"
    expect(normalizeClientText(input)).toBe(
      "Here's what I'm hearing:\n- Project: launch\n- Timeline: July 20",
    )
  })

  it("collapses a literal CRLF to a single newline", () => {
    expect(normalizeClientText("line one\\r\\nline two")).toBe("line one\nline two")
  })

  it("leaves already-correct real newlines untouched", () => {
    expect(normalizeClientText("a\nb")).toBe("a\nb")
  })

  it("converts a literal backslash-t into a tab", () => {
    expect(normalizeClientText("a\\tb")).toBe("a\tb")
  })
})

describe("Agency voice prompts", () => {
  it("defines Agency as the Slack-native concierge when setting identity", () => {
    expect(AGENCY_IDENTITY_PROMPT).toContain("Agency")
    expect(AGENCY_IDENTITY_PROMPT).toContain("Propaganda's Slack-native concierge")
    expect(AGENCY_IDENTITY_PROMPT).toContain("AI teammate")
  })

  it("sets a house voice without impersonating a specific person", () => {
    expect(PROPAGANDA_HOUSE_VOICE_PROMPT).toContain("short, direct Slack messages")
    expect(PROPAGANDA_HOUSE_VOICE_PROMPT).toContain("ask one useful question at a time")
    expect(PROPAGANDA_HOUSE_VOICE_PROMPT).toContain("Do not pretend to be Bobby")
  })

  it("treats a future-tense 'get back with a range' as an open budget, not a re-ask", () => {
    // Regression: the client delegating the range ("get back with a budget range",
    // "scope and get back with a range") must resolve budget as open instead of
    // looping the budget question.
    expect(BUDGET_SIGNAL_PROMPT).toContain("get back with a range")
    expect(BUDGET_SIGNAL_PROMPT).toContain("come back with a range")
    expect(BUDGET_SIGNAL_PROMPT).toContain("NOT asking you to ask them again")
    expect(BUDGET_SIGNAL_PROMPT).toContain("at most ONCE")
  })

  it("treats client intake as first-intent scoping rather than final discovery", () => {
    const prompt = questionSystemPrompt("client")

    expect(prompt).toContain("first-intent Request")
    expect(prompt).toContain("preliminary Quote")
    expect(prompt).toContain("get to a quote-scope as quickly as possible")
    expect(prompt).toContain(
      "likely to change price, timeline, team shape, deliverables, or delivery risk",
    )
    expect(prompt).toContain("Keep the client-facing response tight and scannable")
    expect(prompt).toContain("a small bullet list of what you've captured so far")
    expect(prompt).toContain("insert an actual newline")
    expect(prompt).toContain("never the literal characters backslash-n")
    expect(prompt).toContain("use *bold* (single asterisks)")
    expect(prompt).toContain("a leading dash (-) for bullet items")
    expect(prompt).toContain("do not ask for that same information again")
    expect(prompt).toContain("ask for adjacent scoping details instead")
  })

  it("tells client intake to infer landing page basics and ask quote-scoping questions", () => {
    const prompt = questionSystemPrompt("client")

    expect(prompt).toContain("infer enough goal, service category, and deliverables to move on")
    expect(prompt).toContain("do NOT ask the client to explain positioning")
    expect(prompt).toContain("what visitors should do or feel")
    expect(prompt).toContain("Ask a scope-forming question instead")
    expect(prompt).toContain("What not to do")
    expect(prompt).toContain(
      "do not block on exact audience/CTA details once the product is anchored",
    )
    expect(prompt).toContain("do not ask abstract conversion questions")
    expect(prompt).toContain("would not change the proposal price or delivery plan")
  })
})

describe("LEAN_INTAKE_FIELDS", () => {
  it("contains the five core intake fields", () => {
    expect(LEAN_INTAKE_FIELDS).toEqual([
      "goal",
      "serviceCategory",
      "deliverables",
      "deadline",
      "budgetSignal",
    ])
  })
})

describe("missingFields", () => {
  it("returns all fields for an empty brief", () => {
    expect(missingFields({})).toEqual(LEAN_INTAKE_FIELDS)
  })

  it("returns no fields for a complete brief", () => {
    const brief: PartialBrief = {
      goal: "Redesign the landing page",
      serviceCategory: "Web design",
      deliverables: "Figma mockups + responsive page",
      deadline: "End of Q2",
      budgetSignal: "$5-10k",
    }
    expect(missingFields(brief)).toEqual([])
  })

  it("treats whitespace-only strings as missing", () => {
    const brief: PartialBrief = {
      goal: "   ",
      serviceCategory: "Branding",
      deliverables: "",
      deadline: "Next week",
      budgetSignal: " ",
    }
    expect(missingFields(brief)).toEqual(["goal", "deliverables", "budgetSignal"])
  })

  it("ignores arrays when determining missing scalar fields", () => {
    const brief: PartialBrief = {
      goal: "Improve onboarding",
      serviceCategory: "UX audit",
      deliverables: "Report",
      deadline: "Soon",
      budgetSignal: "TBD",
      references: ["https://example.com"],
      constraints: ["Must be accessible"],
    }
    expect(missingFields(brief)).toEqual([])
  })
})

describe("unresolvedFields", () => {
  const fourFields: PartialBrief = {
    goal: "Launch video",
    serviceCategory: "Brand & web",
    deliverables: "30-60s launch video",
    deadline: "Two weeks",
  }

  it("treats a deferred budget as resolved (the open-budget loop fix)", () => {
    // missingFields still reports budget as empty...
    expect(missingFields(fourFields)).toEqual(["budgetSignal"])
    // ...but with the client handing budget back, the gate is satisfied.
    const deferred: PartialBrief = { ...fourFields, deferredFields: ["budgetSignal"] }
    expect(unresolvedFields(deferred)).toEqual([])
  })

  it("still reports a field that is neither answered nor deferred", () => {
    expect(unresolvedFields(fourFields)).toEqual(["budgetSignal"])
  })

  it("counts a field as resolved once it has a value even if it was deferred", () => {
    const brief: PartialBrief = {
      ...fourFields,
      budgetSignal: "$10k",
      deferredFields: ["budgetSignal"],
    }
    expect(unresolvedFields(brief)).toEqual([])
  })
})

describe("materializeDeferrals", () => {
  it("fills a deferred-but-empty budget with the open-budget marker", () => {
    const brief: PartialBrief = {
      goal: "Launch video",
      serviceCategory: "Brand & web",
      deliverables: "30-60s launch video",
      deadline: "Two weeks",
      deferredFields: ["budgetSignal"],
    }
    const result = materializeDeferrals(brief)
    expect(result.budgetSignal).toMatch(/scope and propose a range/i)
    // A field that already has a value is left untouched.
    expect(result.goal).toBe("Launch video")
  })

  it("is a no-op when nothing was deferred", () => {
    const brief: PartialBrief = { goal: "x", budgetSignal: "$5k" }
    expect(materializeDeferrals(brief)).toBe(brief)
  })
})
