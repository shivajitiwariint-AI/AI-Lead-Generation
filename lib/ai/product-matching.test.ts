import { describe, expect, it } from "vitest";
import { extractEvidence } from "@/lib/ai/evidence-extract";
import {
  evaluateEvidence,
  industryDefaults,
  planSearch,
  productTokens,
  profileInput,
  type EvidenceRow,
  type Search,
  type Strategy,
} from "@/lib/ai/discovery-strategy";

const profile: Strategy = {
  ...profileInput.parse({
    industry: "softwareit",
    products: ["Custom CRM and ERP"],
    buyers: ["Manufacturing & B2B"],
    locations: ["Noida"],
    keywords: [],
    exclude: [],
    notes: "",
  }),
  template: industryDefaults().find((template) => template.industry === "softwareit")!,
  offers: [
    { name: "Custom CRM and ERP", offerType: "service", keywords: [], features: [] },
  ] as unknown as Strategy["offers"],
  version: "version-test",
  approvedBy: "test-user",
};

const search: Search = {
  mode: "hybrid",
  products: ["Custom CRM and ERP"],
  buyer: "",
  location: "Noida",
  keywords: [],
  exclude: [],
  limit: 5,
  minimum: 0,
};

const row = (text: string): EvidenceRow => ({
  company: "Buyer Ltd",
  title: text.slice(0, 120),
  location: "Noida",
  industry: "Manufacturing & B2B",
  url: "https://buyer.acme-requirements.com/rfp/1",
  evidence: text,
  kind: "rfp",
  explicit: true,
  withdrawn: false,
  attributes: {},
  authorized: false,
});

describe("product phrase matching", () => {
  it("drops generic stop words from product tokens", () => {
    expect(productTokens("Custom CRM and ERP")).toEqual(["custom", "crm", "erp"]);
    expect(productTokens("Software Development Services")).toEqual(["development"]);
  });

  it("never treats 'and' as a product match", () => {
    const evaluation = evaluateEvidence(
      row("Supply and delivery of office furniture for the department"),
      profile,
      search,
      "2026-12-15"
    );
    expect(evaluation.rankings[0].matches).not.toContain("and");
    expect(evaluation.rankings[0].points).toBe(0);
  });

  it("still matches meaningful product words", () => {
    const evaluation = evaluateEvidence(
      row("The buyer requires ERP implementation support"),
      profile,
      search,
      "2026-12-15"
    );
    expect(evaluation.rankings[0].matches).toEqual(expect.arrayContaining(["erp"]));
    expect(evaluation.rankings[0].points).toBeGreaterThan(0);
  });
});

describe("remote delivery", () => {
  it("does not reject a foreign buyer when remote delivery is allowed", () => {
    const foreign = row("The buyer requires ERP implementation support");
    foreign.location = "Austin, Texas, United States";
    const strict = evaluateEvidence(foreign, profile, search, "2026-12-15");
    expect(strict.reject).toBe("location");
    const remote = evaluateEvidence(foreign, profile, { ...search, remote: true }, "2026-12-15");
    expect(remote.reject).toBeNull();
    expect(remote.reasons.join(" ")).toMatch(/Remote delivery allowed/);
    expect(remote.rankings[0].points).toBeGreaterThan(0);
  });

  it("uses planning signals in generated queries without relaxing the keyword filter", () => {
    const plan = planSearch(profile, { ...search, planningSignals: ["warehouse"] });
    expect(plan.queries.join(" ")).toMatch(/warehouse/);
    const evaluation = evaluateEvidence(row("office furniture supply"), profile, { ...search, planningSignals: ["warehouse"] }, "2026-12-15");
    expect(evaluation.reject).not.toBeNull();
  });
});

describe("tender demand verbs", () => {
  it("recognizes ordinary procurement language as explicit demand", () => {
    expect(extractEvidence("Supply of desktop computers and printers").explicitDemand.value).toBe("true");
    expect(extractEvidence("Purchase of CCTV cameras").explicitDemand.value).toBe("true");
  });
});
