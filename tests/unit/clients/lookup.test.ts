import { describe, expect, it } from "vitest"
import { isPlaceholderClientName } from "../../../src/clients/lookup"

describe("isPlaceholderClientName", () => {
  it("treats empty or missing names as placeholders", () => {
    expect(isPlaceholderClientName(undefined, "T123")).toBe(true)
    expect(isPlaceholderClientName(null, "T123")).toBe(true)
    expect(isPlaceholderClientName("   ", "T123")).toBe(true)
  })

  it("treats the onboarding 'Workspace T…' fallback as a placeholder", () => {
    expect(isPlaceholderClientName("Workspace T08ABC123", "T08ABC123")).toBe(true)
  })

  it("treats a name equal to the raw team id as a placeholder", () => {
    expect(isPlaceholderClientName("T08ABC123", "T08ABC123")).toBe(true)
  })

  it("treats a real company name as resolved", () => {
    expect(isPlaceholderClientName("Blackbird", "T08ABC123")).toBe(false)
    expect(isPlaceholderClientName("Acme Co", null)).toBe(false)
  })
})
