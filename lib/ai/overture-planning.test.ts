import { describe, expect, it } from "vitest";
import {
  overtureCategoriesForHints,
  overturePermittedForTypes,
  planOvertureJob,
  planOvertureJobs,
  resolveKnownLocation,
  resolveKnownLocations,
} from "./overture-planning";
import { draftFromOvertureRecord, missingForApproval } from "./smart-discovery";

describe("overture location resolution", () => {
  it("resolves Noida from ICP-style free text", () => {
    const found = resolveKnownLocation(["Noida, Uttar Pradesh, India"]);
    expect(found?.label).toBe("Noida");
    expect(found?.bbox).toEqual({ minLon: 77.28, minLat: 28.5, maxLon: 77.5, maxLat: 28.66 });
    expect(found?.country).toBe("IN");
  });

  it("resolves aliases and returns null for unsupported places", () => {
    expect(resolveKnownLocation(["New Delhi"])?.label).toBe("Delhi");
    expect(resolveKnownLocation(["Bangalore"])?.label).toBe("Bengaluru");
    expect(resolveKnownLocation(["Atlantis"])?.label).toBeUndefined();
    // Bare country names never resolve to invented coordinates.
    expect(resolveKnownLocation(["India"])?.label).toBeUndefined();
  });
});

describe("overture planning gates", () => {
  const base = {
    locationText: "Noida",
    icpIds: ["icp-1"],
    products: ["Website Development"],
    keywords: ["website"],
    marketScope: "domestic",
    opportunityTypes: ["direct"],
    limit: 20,
  };

  it("plans a bounded Noida job with software categories", () => {
    const result = planOvertureJob(base);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.locality).toBe("Noida");
      expect(result.plan.country).toBe("IN");
      expect(result.plan.categories).toEqual([
        "software_development",
        "information_technology_company",
        "marketing_agency",
      ]);
      expect(result.plan.maxResults).toBe(20);
      expect(result.plan.planKey).toMatch(/^overture-[0-9a-f]{8}$/);
    }
  });

  it("is deterministic for identical plans", () => {
    const a = planOvertureJob(base);
    const b = planOvertureJob({ ...base });
    expect(a.ok && b.ok && a.plan.planKey === b.plan.planKey).toBe(true);
    const c = planOvertureJob({ ...base, locationText: "Delhi" });
    expect(a.ok && c.ok && a.plan.planKey !== c.plan.planKey).toBe(true);
  });

  it("skips explicit-demand-only opportunity types", () => {
    expect(overturePermittedForTypes(["government"])).toBe(false);
    expect(overturePermittedForTypes(["freelance"])).toBe(false);
    expect(overturePermittedForTypes(["contract"])).toBe(false);
    expect(overturePermittedForTypes(["all"])).toBe(true);
    expect(overturePermittedForTypes(["website"])).toBe(true);
    const result = planOvertureJob({ ...base, opportunityTypes: ["government"] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("opportunity_type");
  });

  it("refuses unresolved locations with a configuration message", () => {
    const result = planOvertureJob({ ...base, locationText: "Springfield" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("location_unresolved");
      expect(result.message).toMatch(/never guessed/);
    }
  });

  it("blocks out-of-market domestic locations", () => {
    const result = planOvertureJob({
      ...base,
      locationText: "Noida",
      marketScope: "domestic",
      homeCountry: "AE",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("market_mismatch");
    const both = planOvertureJob({ ...base, marketScope: "both", homeCountry: "AE" });
    expect(both.ok).toBe(true);
  });

  it("maps industry hints to real taxonomy values and leaves unknowns unfiltered", () => {
    expect(overtureCategoriesForHints(["hospitals and clinics"])).toEqual([
      "hospital",
      "health_care",
      "pharmacy",
    ]);
    expect(overtureCategoriesForHints(["erp"])).toContain("software_development");
    expect(overtureCategoriesForHints(["underwater basket weaving"])).toEqual([]);
  });

  it("maps all nine structured industries to non-empty categories", () => {
    const industries = [
      "softwareit",
      "realestate",
      "retailwholesale",
      "education",
      "healthcare",
      "travelhospitality",
      "financeinsurance",
      "professionalservices",
      "manufacturingb2b",
    ];
    for (const industry of industries) {
      const categories = overtureCategoriesForHints([industry]);
      expect(categories.length, industry).toBeGreaterThan(0);
      expect(categories.some((c) => c.includes("software_development") || c.length > 3)).toBe(true);
    }
    // Custom stays deliberately unfiltered.
    expect(overtureCategoriesForHints(["custom"])).toEqual([]);
    expect(overtureCategoriesForHints(["manufacturingb2b"])).toEqual(["manufacturer"]);
    expect(overtureCategoriesForHints(["travelhospitality"])).toContain("hotel");
  });

  it("resolves international cities with correct countries", () => {
    expect(resolveKnownLocation(["London"])?.country).toBe("GB");
    expect(resolveKnownLocation(["New York"])?.country).toBe("US");
    expect(resolveKnownLocation(["Dubai"])?.country).toBe("AE");
    expect(resolveKnownLocation(["Singapore"])?.country).toBe("SG");
    const both = planOvertureJob({
      locationText: "London",
      icpIds: ["i1"],
      marketScope: "both",
      opportunityTypes: ["direct"],
      limit: 10,
    });
    expect(both.ok).toBe(true);
    if (both.ok) expect(both.plan.country).toBe("GB");
    const domesticMismatch = planOvertureJob({
      locationText: "London",
      icpIds: ["i1"],
      marketScope: "domestic",
      homeCountry: "IN",
      opportunityTypes: ["direct"],
      limit: 10,
    });
    expect(domesticMismatch.ok).toBe(false);
  });

  it("different ICPs produce different category plans (M06)", () => {
    const website = planOvertureJob({
      locationText: "Noida",
      icpIds: ["web-icp"],
      products: ["Website Development"],
      keywords: ["website"],
      opportunityTypes: ["website"],
      limit: 10,
    });
    const health = planOvertureJob({
      locationText: "Noida",
      icpIds: ["health-icp"],
      targetIndustries: ["healthcare"],
      products: ["Hospital Management"],
      keywords: ["clinic"],
      opportunityTypes: ["direct"],
      limit: 10,
    });
    expect(website.ok && health.ok).toBe(true);
    if (website.ok && health.ok) {
      expect(website.plan.categories).toContain("software_development");
      expect(health.plan.categories).toEqual(expect.arrayContaining(["hospital", "health_care"]));
      expect(website.plan.categories).not.toEqual(health.plan.categories);
      expect(website.plan.planKey).not.toBe(health.plan.planKey);
    }
  });

  it("plans multiple bounded locations in mention order, capped at three", () => {
    const resolved = resolveKnownLocations(["Delhi and Noida and Mumbai and Pune"]);
    expect(resolved.map((r) => r.label)).toEqual(["Delhi", "Noida", "Mumbai"]);
    const result = planOvertureJobs({
      locationText: "Noida, Delhi",
      icpIds: ["i1"],
      products: ["Website Development"],
      keywords: ["website"],
      marketScope: "domestic",
      opportunityTypes: ["direct"],
      limit: 20,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plans.map((p) => p.matchedLocation)).toEqual(["Noida", "Delhi"]);
      expect(new Set(result.plans.map((p) => p.planKey)).size).toBe(2);
    }
  });

  it("explicit user location overrides ICP locations (no silent broadening)", () => {
    const result = planOvertureJobs({
      locationText: "Noida",
      icpLocations: [{ city: "Greater Noida" }, { city: "Delhi" }, { city: "Gurugram" }],
      icpIds: ["i1"],
      products: ["Website Development"],
      marketScope: "domestic",
      opportunityTypes: ["direct"],
      limit: 10,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plans.map((p) => p.matchedLocation)).toEqual(["Noida"]);
  });

  it("filters domestic multi-location plans to the home country", () => {
    const result = planOvertureJobs({
      locationText: "Noida, London",
      icpIds: ["i1"],
      marketScope: "domestic",
      homeCountry: "IN",
      opportunityTypes: ["all"],
      limit: 10,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plans.map((p) => p.matchedLocation)).toEqual(["Noida"]);
  });
});

describe("overture record drafts", () => {
  const record = {
    sourceRecordId: "abc123",
    name: "Acme Web Studio",
    category: "software_development",
    website: "https://acme.example.com",
    country: "IN",
    locality: "Noida",
    region: "Uttar Pradesh",
    confidence: 0.9,
    provenance: { dataset: "meta", provider: "meta", license: "CDLA-Permissive-2.0" },
    datasetRelease: "2026-11-18.0",
    attribution: "Overture Maps Foundation - Places (open data; upstream providers Meta, Microsoft)",
  };

  it("builds an inferred (never explicit) business draft with provenance", () => {
    const out = draftFromOvertureRecord(record, { overtureJobId: "job-1", overtureRunId: "run-1" });
    expect(out).not.toBeNull();
    expect(out!.draft.kind).toBe("business");
    expect(out!.draft.explicit).toBe(false);
    expect(out!.draft.company).toBe("Acme Web Studio");
    expect(out!.draft.url).toBe("https://acme.example.com/");
    expect(out!.draft.evidence).toMatch(/inferred prospect, not a buyer requirement/);
    expect(out!.draft.evidence).toMatch(/URL: https:\/\/acme\.example\.com/);
    expect(out!.draft.sourceMeta).toMatchObject({
      source: "overture_places",
      sourceRecordId: "abc123",
      datasetRelease: "2026-11-18.0",
      license: "CDLA-Permissive-2.0",
      overtureJobId: "job-1",
    });
    expect(missingForApproval(out!.draft)).not.toContain("organization");
  });

  it("rejects records without names and drops unsafe websites", () => {
    expect(draftFromOvertureRecord({ category: "shopping" }, { overtureJobId: "j", overtureRunId: "r" })).toBeNull();
    const out = draftFromOvertureRecord(
      { ...record, website: "notaurl" },
      { overtureJobId: "j", overtureRunId: "r" }
    );
    expect(out!.draft.url).toBe("");
    expect(out!.draft.sourceMeta?.website).toBeNull();
    expect(missingForApproval(out!.draft)).toContain("source URL");
  });
});
