import { describe, expect, it } from "vitest";
import { resolveBusinessContext, type IcpContext } from "@/lib/business-context";
import { suggestBusinessSetup } from "@/lib/business-suggestions";

const icp: IcpContext = {
  id: "icp-1",
  name: "Manufacturing ERP Buyers",
  version: 1,
  status: "approved",
  targetIndustries: ["manufacturingb2b"],
  locations: [{ city: "Noida", country: "India" }],
  positiveKeywords: ["ERP"],
  negativeKeywords: ["job vacancy"],
  products: ["ERP Suite"],
  scoreThreshold: 50,
  companySize: "51-200 employees",
};

describe("business setup suggestions", () => {
  it("suggests missing values only from the tenant's own data", () => {
    const context = resolveBusinessContext({
      company: {
        industry: "softwareit",
        products: [{ name: "ERP Suite", features: ["inventory"] }],
      },
      icps: [icp],
    });
    const suggestions = suggestBusinessSetup(context, {
      industrySignals: ["request for proposal"],
      industryNegative: ["internship"],
    });
    const description = suggestions.find((row) => row.id === "description");
    expect(description?.value).toBe("Software & IT business offering ERP Suite.");
    expect(suggestions.find((row) => row.id === "segments")?.value).toEqual(["manufacturingb2b"]);
    expect(suggestions.find((row) => row.id === "locations")?.value).toEqual(["Noida, India"]);
    expect(suggestions.find((row) => row.id === "companySizes")?.value).toEqual(["51-200 employees"]);
    expect(suggestions.find((row) => row.id === "objectives")?.value).toEqual([
      { objective: "Generate qualified opportunities for ERP Suite" },
    ]);
    expect(suggestions.find((row) => row.id === "products-ERP Suite-keywords")?.value).toEqual([
      "ERP Suite",
      "inventory",
      "erp",
      "suite",
    ]);
    expect(suggestions.find((row) => row.id === "intent-signals")?.appliesTo).toBe("icp");
    expect(suggestions.find((row) => row.id === "negative-keywords")?.value).toEqual(["internship"]);
    expect(suggestions.find((row) => row.id === "agent-instructions")?.value).toMatch(/Business context/);
  });

  it("does not invent a description when there is no catalogue", () => {
    const context = resolveBusinessContext({ company: { industry: "healthcare" } });
    const suggestions = suggestBusinessSetup(context);
    expect(suggestions.find((row) => row.id === "description")).toBeUndefined();
    expect(suggestions.find((row) => row.id === "objectives")).toBeUndefined();
  });

  it("flags products without an approved ICP", () => {
    const context = resolveBusinessContext({
      company: { industry: "softwareit", products: [{ name: "CRM Suite" }] },
      icps: [icp],
    });
    const suggestions = suggestBusinessSetup(context);
    expect(suggestions.find((row) => row.id === "icp-CRM Suite")?.appliesTo).toBe("icp");
  });
});
