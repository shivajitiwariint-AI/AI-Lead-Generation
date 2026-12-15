import { describe, expect, it } from "vitest";
import { opportunityMode } from "@/lib/ai/opportunity-mode";

const candidate = (overrides: Record<string, unknown>) =>
  ({
    classification: "inferred",
    kind: "request",
    location: "Noida",
    ...overrides,
  }) as never;

describe("business opportunity classification", () => {
  it("keeps explicit requirements separate from inferred prospects", () => {
    expect(opportunityMode(candidate({ classification: "explicit_active" }))).toBe("explicit_requirement");
    expect(opportunityMode(candidate({ classification: "explicit_unknown" }))).toBe("explicit_requirement");
    expect(opportunityMode(candidate({ classification: "inferred" }))).toBe("potential_customer");
    expect(opportunityMode(candidate({ classification: "insufficient_evidence" }))).toBe("potential_customer");
  });

  it("classifies website evidence as a website prospect, not a confirmed need", () => {
    expect(opportunityMode(candidate({ kind: "website" }))).toBe("website_prospect");
  });

  it("only marks international outsourcing when remote delivery is allowed and the buyer is outside the target", () => {
    expect(
      opportunityMode(candidate({ location: "Austin, United States" }), {
        remote: true,
        targetLocation: "Noida",
      })
    ).toBe("international_outsourcing");
    expect(
      opportunityMode(candidate({ location: "Noida" }), { remote: true, targetLocation: "Noida" })
    ).toBe("potential_customer");
    expect(
      opportunityMode(candidate({ location: "Austin, United States" }), { targetLocation: "Noida" })
    ).toBe("potential_customer");
  });
});
