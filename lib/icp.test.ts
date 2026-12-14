import { describe, expect, it } from "vitest";
import {
  INDUSTRY_OPTIONS,
  applyIcpsToSearch,
  generateIcpQueries,
  icpInput,
  queryExcluded,
  unknownIcpProducts,
  type IcpRecord,
} from "@/lib/icp";

const baseIcp: IcpRecord = {
  id: "icp-1",
  version: 3,
  tenantId: "tenant-1",
  name: "ERP buyers",
  sellerIndustry: "softwareit",
  targetIndustries: ["manufacturingb2b"],
  locations: [{ city: "Noida", country: "India" }],
  problems: ["manual inventory tracking"],
  intentSignals: ["stock mismatch"],
  positiveKeywords: ["ERP"],
  negativeKeywords: ["job vacancy", "internship"],
  products: ["Custom CRM and ERP"],
};

describe("icpInput validation", () => {
  it("accepts a valid profile and canonical industry values", () => {
    const parsed = icpInput.parse({
      name: "ERP buyers",
      targetIndustries: ["manufacturingb2b", "retailwholesale"],
      products: ["Custom CRM and ERP"],
    });
    expect(parsed.targetIndustries).toHaveLength(2);
  });

  it("rejects empty targets, duplicates and target/excluded conflicts", () => {
    expect(icpInput.safeParse({ name: "x", targetIndustries: [] }).success).toBe(false);
    expect(
      icpInput.safeParse({ name: "x", targetIndustries: ["realestate", "Real Estate"] }).success
    ).toBe(false);
    expect(
      icpInput.safeParse({
        name: "x",
        targetIndustries: ["softwareit"],
        excludedIndustries: ["software_it"],
      }).success
    ).toBe(false);
  });
});

describe("generateIcpQueries", () => {
  it("generates queries for every one of the ten industries", () => {
    for (const option of INDUSTRY_OPTIONS) {
      const plan = generateIcpQueries({
        icp: { ...baseIcp, targetIndustries: [option.value] },
        products: ["Custom CRM and ERP"],
        location: "Delhi",
      });
      expect(plan.queries.length).toBeGreaterThan(0);
      expect(plan.targetIndustries).toEqual([option.value]);
      expect(plan.queries[0].query.toLowerCase()).toContain(
        option.label.split(" & ")[0].toLowerCase()
      );
    }
  });

  it("REGRESSION: a Software & IT seller targeting manufacturing generates manufacturing buyer queries, not software-company searches", () => {
    const plan = generateIcpQueries({
      icp: {
        ...baseIcp,
        sellerIndustry: "softwareit",
        targetIndustries: ["manufacturingb2b"],
      },
      products: ["Custom CRM and ERP"],
      location: "Noida",
    });
    const all = plan.queries.map((entry) => entry.query.toLowerCase()).join(" | ");
    expect(all).toContain("manufacturing");
    expect(all).not.toContain("software & it");
    expect(plan.sellerIndustry).toBe("softwareit");
    expect(plan.targetIndustries).toEqual(["manufacturingb2b"]);
  });

  it("filters queries containing negative keywords", () => {
    const plan = generateIcpQueries({
      icp: { ...baseIcp, negativeKeywords: ["manufacturing"] },
      products: ["ERP"],
    });
    expect(plan.queries).toHaveLength(0);
    expect(queryExcluded("ERP for Manufacturing companies", ["manufacturing"])).toBe(true);
    expect(queryExcluded("ERP for Retail companies", ["manufacturing"])).toBe(false);
  });

  it("is bounded, deduplicated and records the ICP version", () => {
    const plan = generateIcpQueries({
      icp: { ...baseIcp, targetIndustries: ["manufacturingb2b", "retailwholesale", "education"] },
      products: ["ERP", "CRM", "Inventory"],
      location: "Delhi",
      maxQueries: 3,
    });
    expect(plan.queries).toHaveLength(3);
    expect(plan.capped).toBe(true);
    expect(plan.version).toBe(3);
    expect(new Set(plan.queries.map((entry) => entry.query.toLowerCase())).size).toBe(3);
    expect(plan.queries.every((entry) => entry.rationale.length > 10)).toBe(true);
  });

  it("supports every query mode", () => {
    for (const mode of ["business", "requirement", "rfp", "tender", "supplier", "distributor", "product", "customer"] as const) {
      const plan = generateIcpQueries({ icp: baseIcp, products: ["ERP"], mode });
      expect(plan.mode).toBe(mode);
      expect(plan.queries.length).toBeGreaterThan(0);
    }
  });
});

describe("applyIcpsToSearch", () => {
  const search = {
    products: ["Custom CRM and ERP"],
    buyer: "",
    location: "",
    keywords: ["existing"],
    exclude: ["existing-exclude"],
  };

  it("fills missing search fields and keeps explicit ones", () => {
    const merged = applyIcpsToSearch(
      [
        {
          id: "icp-1",
          version: 3,
          targetIndustries: ["manufacturingb2b"],
          locations: [{ city: "Noida" }],
          positiveKeywords: ["ERP"],
          negativeKeywords: ["job vacancy"],
          products: ["Inventory Suite"],
        },
      ],
      search
    );
    expect(merged.buyer).toBe("Manufacturing & B2B");
    expect(merged.location).toBe("Noida");
    expect(merged.products).toEqual(["Custom CRM and ERP", "Inventory Suite"]);
    expect(merged.keywords).toEqual(["existing", "ERP"]);
    expect(merged.exclude).toEqual(["existing-exclude", "job vacancy"]);
    expect(merged.icpIds).toEqual(["icp-1"]);
    expect(merged.icpVersions).toEqual([{ id: "icp-1", version: 3 }]);

    const explicit = applyIcpsToSearch(
      [{ id: "icp-2", version: 1, targetIndustries: ["education"] }],
      { ...search, buyer: "Healthcare" }
    );
    expect(explicit.buyer).toBe("Healthcare");
  });

  it("does not mutate the input search", () => {
    const snapshot = JSON.stringify(search);
    applyIcpsToSearch([{ id: "i", version: 1, targetIndustries: ["education"], positiveKeywords: ["x"] }], search);
    expect(JSON.stringify(search)).toBe(snapshot);
  });
});

describe("Medhavya proposed ICP query previews", () => {
  const medhavyaIcps: IcpRecord[] = [
    { id: "m1", version: 1, tenantId: "med", name: "ERP Development", sellerIndustry: "softwareit", targetIndustries: ["manufacturingb2b", "retailwholesale"], problems: ["manual stock and order tracking"], products: ["Custom CRM and ERP"], locations: [{ city: "Noida" }] },
    { id: "m2", version: 1, tenantId: "med", name: "Inventory Management", sellerIndustry: "softwareit", targetIndustries: ["manufacturingb2b", "retailwholesale"], problems: ["stock mismatch"], products: ["Custom CRM and ERP"], locations: [{ city: "Noida" }] },
    { id: "m3", version: 1, tenantId: "med", name: "CRM Development", sellerIndustry: "softwareit", targetIndustries: ["professionalservices", "education"], problems: ["leads lost in spreadsheets"], products: ["Custom CRM and ERP"], locations: [{ city: "Noida" }] },
    { id: "m4", version: 1, tenantId: "med", name: "Document AI", sellerIndustry: "softwareit", targetIndustries: ["financeinsurance", "professionalservices"], problems: ["manual invoice data entry"], products: ["Document AI Enterprise"], locations: [{ city: "Noida" }] },
    { id: "m5", version: 1, tenantId: "med", name: "AI Workflow Automation", sellerIndustry: "softwareit", targetIndustries: ["manufacturingb2b", "healthcare"], problems: ["repetitive manual operations"], products: ["Business Automation"], locations: [{ city: "Noida" }] },
    { id: "m6", version: 1, tenantId: "med", name: "Custom Software and IT Outsourcing", sellerIndustry: "softwareit", targetIndustries: ["manufacturingb2b", "softwareit"], problems: ["no in-house development capacity"], products: ["IT Outsourcing"], locations: [{ city: "Noida" }] },
  ];

  it("generates bounded, industry-correct previews for all six profiles", () => {
    for (const icp of medhavyaIcps) {
      const plan = generateIcpQueries({ icp, mode: "business", maxQueries: 8 });
      console.log(`[${icp.name}] ${plan.queries.map((entry) => entry.query).join(" || ")}`);
      expect(plan.queries.length).toBeGreaterThan(0);
      expect(plan.queries.length).toBeLessThanOrEqual(8);
      expect(plan.sellerIndustry).toBe("softwareit");
      if (!icp.targetIndustries.includes("softwareit")) {
        for (const entry of plan.queries) {
          expect(entry.targetIndustry).not.toBe("softwareit");
        }
      }
    }
  });

  it("ERP manufacturing searches target manufacturing buyers, not software companies", () => {
    const plan = generateIcpQueries({ icp: medhavyaIcps[0], mode: "business" });
    const text = plan.queries.map((entry) => entry.query.toLowerCase()).join(" | ");
    expect(text).toContain("manufacturing");
    expect(text).not.toContain("software & it");
  });
});

describe("product associations", () => {
  it("reports ICP products missing from the tenant catalogue", () => {
    expect(
      unknownIcpProducts(["ERP", "Ghost Product"], ["ERP", "CRM"])
    ).toEqual(["Ghost Product"]);
    expect(unknownIcpProducts(["erp"], ["ERP"])).toEqual([]);
  });
});
