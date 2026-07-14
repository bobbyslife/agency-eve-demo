import { describe, expect, it, vi } from "vitest"
import {
  buildPrompt,
  draftQuote,
  normalizeTiers,
  type QuoteDraft,
  type QuoteDrafter,
  quoteDraftSchema,
  TIER_NAMES,
  toStringList,
} from "../../../src/quote/draft"
import type { ResearchNote, Vendor } from "../../../src/shared/types"
import { BriefId, RequestId, VendorId } from "../../../src/shared/types"

function makeBrief(overrides: { goal?: string; serviceCategory?: string } = {}) {
  return {
    id: BriefId("brief-1"),
    requestId: RequestId("req-1"),
    goal: overrides.goal ?? "Build a brand strategy",
    serviceCategory: overrides.serviceCategory ?? "brand strategy",
    deliverables: "Positioning framework and messaging",
    deadline: "End of quarter",
    budgetSignal: "$20k–$30k",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  }
}

function makeVendor(overrides: Partial<Vendor> = {}): Vendor {
  return {
    id: VendorId("vendor-1"),
    name: "Propaganda",
    active: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  }
}

const fakeDrafter: QuoteDrafter = {
  async draft(): Promise<QuoteDraft> {
    return {
      vendorId: VendorId("vendor-1"),
      scope: "Brand strategy sprint including positioning and messaging.",
      timeline: "2 weeks",
      price: "$22,000",
      tiers: [
        {
          name: "Comprehensive",
          summary: "Everything included",
          deliverables: ["Positioning", "Messaging", "Workshops"],
          price: "$22,000",
          timeline: "2 weeks",
        },
        {
          name: "Standard",
          summary: "Core outcome",
          deliverables: ["Positioning", "Messaging"],
          price: "$16,000",
          timeline: "2 weeks",
        },
        {
          name: "Essential",
          summary: "Lean version",
          deliverables: ["Positioning"],
          price: "$10,000",
          timeline: "1 week",
        },
      ],
      assumptions: ["Client provides existing brand assets."],
      uncertainty: ["Final timeline depends on stakeholder availability."],
    }
  },
}

describe("draftQuote", () => {
  it("returns a draft from a fake LLM", async () => {
    const draft = await draftQuote(
      {
        vendor: makeVendor(),
        brief: makeBrief(),
        corpus: {
          services: [
            {
              id: "svc-1" as never,
              name: "Brand Strategy Sprint",
              description: "Brand positioning.",
              typicalDeliverables: ["Positioning framework"],
              active: true,
              createdAt: new Date(),
              updatedAt: new Date(),
              relevanceScore: 0.9,
            },
          ],
          pastQuotes: [
            {
              id: "pq-1" as never,
              scopeSummary: "Past brand strategy.",
              finalPrice: "$22k",
              timeline: "2 weeks",
              tags: ["b2b"],
              createdAt: new Date(),
              updatedAt: new Date(),
              relevanceScore: 0.8,
            },
          ],
        },
      },
      fakeDrafter,
    )

    expect(draft.scope).toBe("Brand strategy sprint including positioning and messaging.")
    expect(draft.timeline).toBe("2 weeks")
    expect(draft.price).toBe("$22,000")
    expect(draft.tiers).toHaveLength(3)
    expect(draft.tiers.map((t) => t.name)).toEqual(["Comprehensive", "Standard", "Essential"])
    expect(draft.tiers[0]?.price).toBe("$22,000")
    expect(draft.assumptions).toEqual(["Client provides existing brand assets."])
    expect(draft.uncertainty).toEqual(["Final timeline depends on stakeholder availability."])
  })

  it("renders external research notes into the prompt, labelled unverified", () => {
    const researchNotes: ResearchNote[] = [
      {
        id: "note-1",
        requestId: RequestId("req-1"),
        topic: "Competitors",
        finding: "A rival charges $40k for this scope.",
        url: "https://example.com/pricing",
        confidence: "high",
        createdAt: new Date("2026-01-01"),
      },
    ]

    const prompt = buildPrompt({
      vendor: makeVendor(),
      brief: makeBrief(),
      corpus: { services: [], pastQuotes: [] },
      researchNotes,
    })

    expect(prompt).toContain("A rival charges $40k for this scope.")
    expect(prompt).toContain("https://example.com/pricing")
    expect(prompt).toContain("unverified")
  })

  it("anchors pricing to a concrete client budget instead of NYC market rates", () => {
    const prompt = buildPrompt({
      vendor: makeVendor(),
      brief: { ...makeBrief(), budgetSignal: "$500" },
      corpus: { services: [], pastQuotes: [] },
    })

    expect(prompt).toContain("CONCRETE BUDGET")
    expect(prompt).toContain("$500")
    expect(prompt).toContain("Do NOT propose any tier priced above the client's stated budget")
    // The market-rate default must not be the active pricing instruction here.
    expect(prompt).not.toContain("No concrete budget was given")
  })

  it("falls back to NYC market rates when the budget is open (no figure)", () => {
    const prompt = buildPrompt({
      vendor: makeVendor(),
      brief: { ...makeBrief(), budgetSignal: "open — you propose" },
      corpus: { services: [], pastQuotes: [] },
    })

    expect(prompt).toContain("No concrete budget was given")
    expect(prompt).toContain("New York City agency market rates")
    expect(prompt).not.toContain("CONCRETE BUDGET")
  })

  it("shows a placeholder when there are no research notes", () => {
    const prompt = buildPrompt({
      vendor: makeVendor(),
      brief: makeBrief(),
      corpus: { services: [], pastQuotes: [] },
    })
    expect(prompt).toContain("No external research.")
  })

  it("does not call a real LLM when a fake drafter is provided", async () => {
    const drafterSpy = vi.fn().mockResolvedValue({
      vendorId: VendorId("vendor-1"),
      scope: "Scope",
      timeline: "1 week",
      price: "$1k",
      tiers: [],
      assumptions: [],
      uncertainty: [],
    })

    await draftQuote(
      {
        vendor: makeVendor(),
        brief: makeBrief(),
        corpus: { services: [], pastQuotes: [] },
      },
      { draft: drafterSpy },
    )

    expect(drafterSpy).toHaveBeenCalledTimes(1)
  })
})

describe("quoteDraftSchema leniency", () => {
  const threeGoodTiers = [
    { summary: "Full", deliverables: ["a", "b"], price: "$75,000", timeline: "5 weeks" },
    { summary: "Core", deliverables: ["a"], price: "$58,000", timeline: "4 weeks" },
    { summary: "Lean", deliverables: ["a"], price: "$45,000", timeline: "4 weeks" },
  ]

  it("accepts a lone string for assumptions and a missing uncertainty (the production crash)", () => {
    const result = quoteDraftSchema.safeParse({
      scope: "Event production scope.",
      timeline: "4–5 weeks",
      price: "$45,000–$75,000",
      tiers: threeGoodTiers,
      assumptions: "Blackbird venue is pre-secured or is a pass-through cost.",
      // uncertainty deliberately omitted
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.assumptions).toEqual([
        "Blackbird venue is pre-secured or is a pass-through cost.",
      ])
      expect(result.data.uncertainty).toEqual([])
    }
  })

  it("coerces numeric tier price/timeline and a string deliverables field", () => {
    const result = quoteDraftSchema.safeParse({
      scope: "s",
      timeline: "t",
      price: "p",
      tiers: [{ summary: "x", deliverables: "single deliverable", price: 75000, timeline: 5 }],
      assumptions: ["a"],
      uncertainty: ["u"],
    })
    expect(result.success).toBe(true)
    if (result.success) {
      const [tier] = result.data.tiers
      expect(tier?.deliverables).toEqual(["single deliverable"])
      expect(tier?.price).toBe("75000")
      expect(tier?.timeline).toBe("5")
    }
  })
})

describe("toStringList", () => {
  it("returns an empty array for null/undefined", () => {
    expect(toStringList(undefined)).toEqual([])
    expect(toStringList(null)).toEqual([])
  })

  it("splits a multi-line string and strips bullet prefixes and blanks", () => {
    expect(toStringList("line1\n- line2\n* line3\n\n  • line4  ")).toEqual([
      "line1",
      "line2",
      "line3",
      "line4",
    ])
  })

  it("passes through an existing array, trimming and dropping blanks", () => {
    expect(toStringList(["  a ", "", "b"])).toEqual(["a", "b"])
  })
})

describe("normalizeTiers", () => {
  const good = (n: string) => ({
    summary: `${n} tier`,
    deliverables: [`${n} work`],
    price: "$10,000",
    timeline: "2 weeks",
  })

  it("maps three tiers to the stable highest→lowest labels", () => {
    const tiers = normalizeTiers([good("A"), good("B"), good("C")])
    expect(tiers.map((t) => t.name)).toEqual([...TIER_NAMES])
  })

  it("drops a blank placeholder tier the model appends (the production bug)", () => {
    const tiers = normalizeTiers([
      good("A"),
      good("B"),
      good("C"),
      { summary: "", deliverables: [""], price: "", timeline: "" },
    ])
    expect(tiers).toHaveLength(3)
    expect(tiers.map((t) => t.name)).toEqual([...TIER_NAMES])
  })

  it("trims whitespace and blank deliverables", () => {
    const [first] = normalizeTiers([
      {
        summary: "  Flagship  ",
        deliverables: [" build ", "", "  "],
        price: " $70k ",
        timeline: " 6 wks ",
      },
      good("B"),
      good("C"),
    ])
    expect(first?.summary).toBe("Flagship")
    expect(first?.deliverables).toEqual(["build"])
    expect(first?.price).toBe("$70k")
  })

  it("keeps only the top three when the model over-produces", () => {
    const tiers = normalizeTiers([good("A"), good("B"), good("C"), good("D")])
    expect(tiers).toHaveLength(3)
  })

  it("throws a clear error when fewer than three usable tiers survive", () => {
    expect(() => normalizeTiers([good("A"), good("B")])).toThrow(/expected 3/)
  })

  it("throws when a surviving tier is missing required fields", () => {
    expect(() =>
      normalizeTiers([
        {
          summary: "Has summary but no price",
          deliverables: ["x"],
          price: "",
          timeline: "2 weeks",
        },
        good("B"),
        good("C"),
      ]),
    ).toThrow(/missing required fields/)
  })
})
