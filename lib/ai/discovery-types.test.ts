import { describe, expect, it } from "vitest";
import {
  confidenceScore,
  deriveObservedInferred,
  effectiveDiscoveryType,
  explicitBudget,
  explicitDeadline,
  normalizeDiscoveryType,
  parseDiscoveryType,
  parseExplicitDate,
  researchTypeBlocker,
} from "@/lib/ai/discovery-types";

describe("discovery type parsing", () => {
  it("accepts known types strictly, rejects unknown ones", () => {
    expect(parseDiscoveryType("potential_businesses")).toBe("potential_businesses");
    expect(parseDiscoveryType("govt_procurement")).toBe("govt_procurement");
    expect(parseDiscoveryType("bogus")).toBeNull();
    expect(parseDiscoveryType(undefined)).toBeNull();
    expect(parseDiscoveryType(42)).toBeNull();
  });

  it("falls back leniently to potential_businesses", () => {
    expect(normalizeDiscoveryType("project_requirements")).toBe("project_requirements");
    expect(normalizeDiscoveryType("nope")).toBe("potential_businesses");
    expect(normalizeDiscoveryType(undefined)).toBe("potential_businesses");
  });
});

describe("fail-closed research types", () => {
  it("blocks govt procurement (no permitted tender source configured)", () => {
    const blocker = researchTypeBlocker("govt_procurement");
    expect(blocker).toContain("not configured");
  });

  it("blocks inbound/manual types from running as research", () => {
    expect(researchTypeBlocker("inbound_enquiries")).toContain("webhooks");
    expect(researchTypeBlocker("manual_imported")).toContain("CSV import");
  });

  it("allows live research types", () => {
    for (const t of ["potential_businesses", "project_requirements", "outsourcing_partnerships"] as const) {
      expect(researchTypeBlocker(t)).toBeNull();
    }
  });
});

describe("effectiveDiscoveryType", () => {
  it("labels only intent posts as project requirements", () => {
    expect(effectiveDiscoveryType("project_requirements", "X", false)).toBe("project_requirements");
    expect(effectiveDiscoveryType("project_requirements", "Reddit", false)).toBe("project_requirements");
    expect(effectiveDiscoveryType("project_requirements", "Google Maps", false)).toBe("potential_businesses");
  });

  it("preserves requested type for businesses/partnerships and synthetic demo runs", () => {
    expect(effectiveDiscoveryType("outsourcing_partnerships", "Google Maps", false)).toBe("outsourcing_partnerships");
    expect(effectiveDiscoveryType("project_requirements", "Google Maps", true)).toBe("project_requirements");
    expect(effectiveDiscoveryType("govt_procurement", "Google Maps", false)).toBe("potential_businesses");
  });
});

describe("observed vs inferred separation", () => {
  it("treats live source text as observed and website findings as inferred", () => {
    const { observed, inferred } = deriveObservedInferred(
      { reason: "Real local business found on Google Maps", websiteAnalysis: "Detected: outdated UI", websiteSignals: ["outdated UI"] },
      true,
      false
    );
    expect(observed).toContain("Google Maps");
    expect(inferred).toContain("outdated UI");
  });

  it("never calls synthetic text observed", () => {
    const { observed, inferred } = deriveObservedInferred({ reason: "invented reason" }, false, true);
    expect(observed).toBeNull();
    expect(inferred).toContain("invented reason");
  });
});

describe("explicit facts only", () => {
  it("parses valid explicit dates and rejects junk", () => {
    expect(parseExplicitDate("2026-01-15T00:00:00.000Z")?.toISOString()).toBe("2026-01-15T00:00:00.000Z");
    expect(parseExplicitDate("not-a-date")).toBeNull();
    expect(parseExplicitDate(null)).toBeNull();
    expect(parseExplicitDate(undefined)).toBeNull();
  });

  it("copies budget/deadline only from live payloads", () => {
    const candidate = { budget: "₹50L", deadline: "2026-03-01" };
    expect(explicitBudget(candidate, true, false)).toBe("₹50L");
    expect(explicitBudget(candidate, false, true)).toBeNull();
    expect(explicitBudget(candidate, true, true)).toBeNull();
    expect(explicitDeadline(candidate, true, false)?.toISOString()).toContain("2026-03-01");
    expect(explicitDeadline(candidate, false, false)).toBeNull();
  });

  it("clamps confidence to 0-100 or null", () => {
    expect(confidenceScore(0.9)).toBe(90);
    expect(confidenceScore(1.4)).toBe(100);
    expect(confidenceScore(-0.2)).toBe(0);
    expect(confidenceScore("high")).toBeNull();
    expect(confidenceScore(undefined)).toBeNull();
  });
});
