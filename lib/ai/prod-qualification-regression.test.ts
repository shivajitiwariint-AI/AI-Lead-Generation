import { describe, expect, it } from "vitest";
import { industryDefaults, profileInput, type Strategy } from "@/lib/ai/discovery-strategy";
import {
  assembleSmartResults,
  buildSmartSearch,
  draftFromOvertureRecord,
  draftRow,
  type SmartRecord,
} from "@/lib/ai/smart-discovery";
import { planOvertureJobs } from "@/lib/ai/overture-planning";

/**
 * Regression simulation of the actual Medhavya production run ce72f29a
 * (2026-12-16): Business Website Development ICP v2, Domestic, Noida,
 * effective threshold 60. Before the fix all 10 Noida Overture records were
 * rejected for buyer/keyword reasons; after the fix rejections must carry
 * accurate reasons only (product relevance / score / source URL).
 */

const TODAY = "2026-12-16";

function prodProfile(): Strategy {
  const template = industryDefaults().find((t) => t.industry === "softwareit")!;
  const base = profileInput.parse({
    industry: "softwareit",
    products: ["Business Website Development", "Real Estate Websites", "Website Audit", "Custom CRM and ERP"],
    buyers: [
      "Real Estate",
      "Retail & Wholesale",
      "Education",
      "Healthcare",
      "Travel & Hospitality",
      "Finance & Insurance",
      "Professional Services",
      "Manufacturing & B2B",
      "Software & IT",
      "Other / Custom",
    ],
    locations: ["Noida", "Greater Noida", "Ghaziabad", "Delhi", "Gurugram"],
    keywords: ["website development required", "website redesign required", "ERP implementation required"],
    exclude: ["job vacancy", "internship"],
    minimum: 30,
    sources: ["business", "request", "tender", "rfp", "procurement", "notice", "website", "inbound", "csv"],
    notes: "",
  });
  return {
    ...base,
    template,
    offers: base.products.map((name) => ({
      name,
      offerType: "service",
      keywords: [name.split(" ")[0]],
      features: [],
    })) as unknown as Strategy["offers"],
    version: "prod-v-1",
    approvedBy: "owner",
  };
}

const prodIcp = {
  id: "icp-v2",
  name: "Business Website Development",
  version: 2,
  targetIndustries: [
    "realestate",
    "retailwholesale",
    "education",
    "healthcare",
    "travelhospitality",
    "financeinsurance",
    "professionalservices",
    "manufacturingb2b",
    "custom",
  ],
  locations: [{ city: "Noida" }, { city: "Greater Noida" }, { city: "Delhi" }, { city: "Gurugram" }, { city: "Ghaziabad" }],
  positiveKeywords: ["website development", "website redesign", "business website", "ecommerce website"],
  negativeKeywords: [],
  products: ["Real Estate Websites", "Website Audit", "Business Website Development"],
  scoreThreshold: 60,
};

// Exact records from the production Noida Overture run (2026-12-16).
const prodNoidaRecords = [
  { name: "Ashoka Farm House", category: "property_management", website: "https://youtube.com/channel/UCnjvhOTNzvYLD2KRDwzZ0Fw" },
  { name: "Grocery 4u Retail", category: "grocery_store", website: null },
  { name: "AND", category: "clothing_store", website: null },
  { name: "Global Desi", category: "clothing_store", website: null },
  { name: "Newu", category: "shopping", website: "https://cosmetics-stores.newu.in/newu-logix-city-centre-mall-cosmetics-store-sector-32-noida-69293/Home" },
  { name: "Magic Brics", category: "real_estate_agent", website: "http://magicbricks.com/" },
  { name: "Kidzee Noida 150", category: "school", website: null },
  { name: "Smart Invest Ghaziabad", category: "real_estate_service", website: null },
  { name: "IP Colony", category: "real_estate_service", website: null },
  { name: "AJS Group", category: "real_estate_agent", website: "http://www.ajsdevelopers.com/" },
];

describe("production qualification regression (Medhavya run ce72f29a)", () => {
  it("planner enqueues only Noida when the user selected Noida", () => {
    const result = planOvertureJobs({
      locationText: "Noida",
      icpLocations: prodIcp.locations,
      icpIds: ["icp-v2"],
      targetIndustries: prodIcp.targetIndustries,
      products: prodIcp.products,
      keywords: prodIcp.positiveKeywords,
      marketScope: "domestic",
      opportunityTypes: ["direct", "website"],
      limit: 5,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plans.map((p) => p.matchedLocation)).toEqual(["Noida"]);
  });

  it("never rejects the real Noida records for buyer, keyword or location reasons", () => {
    const profile = prodProfile();
    const search = buildSmartSearch(
      profile,
      [prodIcp],
      { icpIds: ["icp-v2"], location: "Noida", limit: 5 },
      { sources: ["business", "request", "website"] }
    );
    expect(search.minimum).toBe(60); // effective threshold: max(profile 30, ICP 60)
    const records: SmartRecord[] = prodNoidaRecords.map((raw, i) => {
      const normalized = draftFromOvertureRecord(
        {
          sourceRecordId: `prod-${i}`,
          country: "IN",
          locality: "Noida",
          region: "IN-UP",
          confidence: 0.7,
          provenance: { dataset: "meta", provider: "meta", license: "CDLA-Permissive-2.0" },
          datasetRelease: "2026-11-18.0",
          attribution: "Overture Maps Foundation - Places",
          ...raw,
        },
        { overtureJobId: "prod-job", overtureRunId: "prod-run" }
      );
      expect(normalized).not.toBeNull();
      return { id: `cand-${i}`, draft: normalized!.draft, row: draftRow(normalized!.draft) };
    });
    const assembled = assembleSmartResults({ records, profile, search, leads: [], today: TODAY });
    const rejectReasons = assembled.rejected.map((r) => r.reject);
    expect(rejectReasons).not.toContain("buyer");
    expect(rejectReasons).not.toContain("keyword");
    expect(rejectReasons).not.toContain("location");
    // Any remaining rejections carry accurate reasons only.
    for (const reason of rejectReasons) {
      expect(["unsafe source URL", "no product match", "minimum score"]).toContain(reason);
    }
    // Nothing is ever classified as an explicit buyer requirement.
    for (const candidate of assembled.candidates) {
      expect(candidate.classification.startsWith("explicit")).toBe(false);
      expect(candidate.explicit).toBe(false);
    }
  });
});
