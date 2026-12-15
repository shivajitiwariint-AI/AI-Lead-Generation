import { describe, expect, it } from "vitest";
import { resolveBusinessContext, type IcpContext } from "@/lib/business-context";

const icp = (overrides: Partial<IcpContext> = {}): IcpContext => ({
  id: "icp-1",
  name: "ERP Buyers",
  version: 2,
  status: "approved",
  targetIndustries: ["manufacturingb2b"],
  locations: [{ city: "Noida", country: "India" }],
  positiveKeywords: ["ERP implementation"],
  negativeKeywords: ["job vacancy"],
  products: ["ERP Suite"],
  scoreThreshold: 60,
  companySize: "51-200 employees",
  ...overrides,
});

const fullCompany = {
  industry: "softwareit",
  website: "https://example.com",
  description: "Implementation partner",
  products: [
    { name: "ERP Suite", keywords: ["erp"], features: ["inventory"], currency: "INR", active: true },
    { name: "Retired App", active: false },
  ],
  services: [{ name: "Consulting", keywords: ["advisory"] }],
  properties: [
    { key: "deliveryModels", value: "remote, hybrid" },
    { key: "currencies", value: "INR, USD" },
    { key: "targetMarkets", value: "India, UAE" },
  ],
  salesObjectives: [{ objective: "Win manufacturing ERP projects", targetMetric: "qualified leads" }],
  targetMarket: {
    segments: ["Manufacturing & B2B"],
    locations: ["India"],
    companySizes: ["51-200 employees"],
    notes: "Focus on NCR",
  },
};

describe("business context resolver", () => {
  it("combines the existing company fields, approved ICPs, sources and policies", () => {
    const context = resolveBusinessContext({
      company: fullCompany,
      icps: [icp(), icp({ id: "icp-draft", status: "draft", name: "Draft ICP" })],
      sources: [
        { id: "s1", name: "freetender", sourceType: "discovery_feed", approved: true, url: "https://feed.example.com/x" },
        { id: "s2", name: "revoked", sourceType: "discovery_feed", approved: false, url: null },
      ],
    });
    expect(context.industry).toBe("softwareit");
    expect(context.products).toHaveLength(2);
    expect(context.products[0]).toMatchObject({ name: "ERP Suite", currency: "INR", active: true });
    expect(context.segments).toEqual(["Manufacturing & B2B"]);
    expect(context.locations).toEqual(["India"]);
    expect(context.objectives[0].objective).toBe("Win manufacturing ERP projects");
    expect(context.approvedIcps.map((row) => row.id)).toEqual(["icp-1"]);
    expect(context.authorizedSources.map((row) => row.id)).toEqual(["s1"]);
    expect(context.policies.delivery).toEqual(expect.arrayContaining(["remote", "hybrid"]));
    expect(context.policies.currencies).toEqual(expect.arrayContaining(["INR", "USD"]));
    expect(context.policies.markets).toEqual(expect.arrayContaining(["India", "UAE"]));
    expect(context.policies.remote).toBe(true);
    expect(context.searchSignals).toEqual(expect.arrayContaining(["ERP Suite", "Consulting", "Manufacturing & B2B", "ERP implementation"]));
    expect(context.negativeSignals).toEqual(expect.arrayContaining(["job vacancy"]));
    expect(context.completeness.score).toBe(100);
    expect(context.completeness.sections.every((section) => section.status === "complete")).toBe(true);
  });

  it("reports missing sections without inventing values", () => {
    const context = resolveBusinessContext({ company: { industry: "realestate" } });
    expect(context.industry).toBe("realestate");
    expect(context.products).toEqual([]);
    expect(context.services).toEqual([]);
    expect(context.approvedIcps).toEqual([]);
    expect(context.searchSignals).toEqual([]);
    expect(context.policies.remote).toBe(false);
    const identity = context.completeness.sections.find((section) => section.key === "identity");
    expect(identity?.status).toBe("partial");
    expect(context.completeness.score).toBeLessThan(50);
  });

  it("does not mutate the stored company record", () => {
    const company = JSON.parse(JSON.stringify(fullCompany));
    resolveBusinessContext({ company });
    expect(company).toEqual(fullCompany);
  });
});
