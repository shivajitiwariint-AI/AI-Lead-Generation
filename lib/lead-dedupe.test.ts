import { describe, expect, it } from "vitest";
import {
  assessDuplicate,
  bestDuplicate,
  canonicalDomain,
  nameSimilarity,
  normalizeEmail,
  normalizeOrgName,
  normalizePhoneDigits,
} from "@/lib/lead-dedupe";

describe("identity normalization", () => {
  it("canonicalizes domains and rejects non-public hosts", () => {
    expect(canonicalDomain("https://www.Example.com/path?x=1")).toBe("example.com");
    expect(canonicalDomain("example.co.in")).toBe("example.co.in");
    expect(canonicalDomain("http://localhost:3000")).toBeNull();
    expect(canonicalDomain("127.0.0.1")).toBeNull();
    expect(canonicalDomain(null)).toBeNull();
  });

  it("normalizes organization names without collapsing distinct companies", () => {
    expect(normalizeOrgName("Acme Technologies Pvt. Ltd.")).toBe("acme");
    expect(normalizeOrgName("ACME (India) Solutions LLP")).toBe("acme");
    expect(normalizeOrgName("Acme")).toBe("acme");
    expect(normalizeOrgName("Globex Industries")).toBe("globex industries");
    expect(normalizeOrgName(null)).toBe("");
  });

  it("normalizes email and phone", () => {
    expect(normalizeEmail(" Buyer@Example.COM ")).toBe("buyer@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizePhoneDigits("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhoneDigits("0123456789")).toBe("0123456789");
    expect(normalizePhoneDigits("123")).toBeNull();
  });
});

describe("duplicate assessment", () => {
  const base = {
    email: "owner@acme.example",
    phone: "+91 98765 43210",
    website: "https://www.acme.example",
    company: "Acme Technologies Pvt Ltd",
  };

  it("matches exact identifiers with high confidence", () => {
    expect(assessDuplicate(base, { email: "OWNER@acme.example" }).confidence).toBe(1);
    expect(assessDuplicate(base, { phone: "9876543210" }).confidence).toBe(0.95);
    expect(assessDuplicate(base, { website: "acme.example" }).confidence).toBe(0.9);
    expect(assessDuplicate(base, { company: "ACME Technologies Limited" }).confidence).toBe(0.7);
    expect(assessDuplicate(base, { company: "Acme Technologies Limited" }).isDuplicate).toBe(true);
  });

  it("flags similar names for review but does not auto-merge them", () => {
    const assessment = assessDuplicate(
      { company: "Alpha Beta Gamma Delta" },
      { company: "Alpha Beta Gamma Delta Epsilon" }
    );
    expect(assessment.confidence).toBeLessThan(0.7);
    expect(assessment.isDuplicate).toBe(false);
    expect(assessment.reasons[0]).toMatch(/similar organization name/);
  });

  it("never matches unrelated businesses", () => {
    expect(
      assessDuplicate(
        { company: "Acme Technologies", website: "acme.example", email: "a@acme.example" },
        { company: "Globex Manufacturing", website: "globex.example", email: "b@globex.example" }
      ).isDuplicate
    ).toBe(false);
  });

  it("picks the strongest duplicate from a list", () => {
    const best = bestDuplicate(
      { website: "acme.example", company: "Acme" },
      [
        { record: "weak", identity: { company: "Acme Technology Solutions" } },
        { record: "strong", identity: { website: "https://acme.example" } },
      ]
    );
    expect(best?.candidate.record).toBe("strong");
    expect(best?.assessment.confidence).toBe(0.9);
    expect(bestDuplicate({ company: "Nobody" }, [{ record: "x", identity: { company: "Other" } }])).toBeNull();
  });

  it("name similarity is symmetric and bounded", () => {
    expect(nameSimilarity("Acme Technologies", "Acme Technology")).toBeGreaterThan(0);
    expect(nameSimilarity("Acme Technologies", "Acme Technology")).toBe(1);
    expect(nameSimilarity("Acme", "Globex")).toBe(0);
  });
});
