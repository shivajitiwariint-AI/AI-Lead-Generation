import { describe, expect, it } from "vitest";
import {
  INDUSTRY_OPTIONS,
  buyerIndustryMatches,
  canonicalBuyerIndustryKey,
  canonicalIndustry,
  formatIndustry,
} from "@/lib/industry";

describe("industry identifier normalization", () => {
  it("keeps all ten registered types canonical", () => {
    expect(INDUSTRY_OPTIONS).toHaveLength(10);
    for (const option of INDUSTRY_OPTIONS) {
      expect(canonicalIndustry(option.value)).toBe(option.value);
    }
  });

  it("maps legacy underscore and display-name variants", () => {
    expect(canonicalIndustry("software_it")).toBe("softwareit");
    expect(canonicalIndustry("Software & IT")).toBe("softwareit");
    expect(canonicalIndustry("Real Estate")).toBe("realestate");
    expect(canonicalIndustry("real_estate")).toBe("realestate");
    expect(canonicalIndustry("  MANUFACTURING-B2B ")).toBe("manufacturingb2b");
    expect(canonicalIndustry("Travel & Hospitality")).toBe("travelhospitality");
    expect(canonicalIndustry("Finance & Insurance")).toBe("financeinsurance");
    expect(canonicalIndustry("Other / Custom")).toBe("custom");
  });

  it("never collapses one industry into another", () => {
    expect(canonicalIndustry("realestate")).not.toBe(canonicalIndustry("softwareit"));
    expect(canonicalIndustry("realestate")).not.toBe(canonicalIndustry("retailwholesale"));
    expect(canonicalIndustry("software_it")).not.toBe(canonicalIndustry("Real Estate"));
  });

  it("keeps unknown custom codes distinct instead of inheriting a built-in strategy", () => {
    expect(canonicalIndustry("Space Mining")).toBe("space mining");
    expect(canonicalIndustry("Space Mining")).not.toBe(canonicalIndustry("softwareit"));
    expect(canonicalIndustry("")).toBe("");
    expect(canonicalIndustry(null)).toBe("");
  });

  it("formats legacy values for display", () => {
    expect(formatIndustry("software_it")).toBe("Software & IT");
    expect(formatIndustry("realestate")).toBe("Real Estate");
    expect(formatIndustry("Space Mining")).toBe("Space Mining");
    expect(formatIndustry(null)).toBe("—");
  });

  it("maps directory category wording to canonical buyer industries", () => {
    expect(canonicalBuyerIndustryKey("grocery store")).toBe("retailwholesale");
    expect(canonicalBuyerIndustryKey("clothing store")).toBe("retailwholesale");
    expect(canonicalBuyerIndustryKey("shopping")).toBe("retailwholesale");
    expect(canonicalBuyerIndustryKey("school")).toBe("education");
    expect(canonicalBuyerIndustryKey("college university")).toBe("education");
    expect(canonicalBuyerIndustryKey("education")).toBe("education");
    expect(canonicalBuyerIndustryKey("real estate agent")).toBe("realestate");
    expect(canonicalBuyerIndustryKey("real estate service")).toBe("realestate");
    expect(canonicalBuyerIndustryKey("hospital")).toBe("healthcare");
    expect(canonicalBuyerIndustryKey("hotel")).toBe("travelhospitality");
    expect(canonicalBuyerIndustryKey("bank")).toBe("financeinsurance");
    expect(canonicalBuyerIndustryKey("manufacturer")).toBe("manufacturingb2b");
    expect(canonicalBuyerIndustryKey("totally unknown trade")).toBeNull();
  });

  it("matches buyer industries canonically as well as literally", () => {
    expect(buyerIndustryMatches("grocery store", ["Retail & Wholesale"])).toBe(true);
    expect(buyerIndustryMatches("school", ["Education"])).toBe(true);
    expect(buyerIndustryMatches("real estate agent", ["Real Estate"])).toBe(true);
    expect(buyerIndustryMatches("hospital", ["Healthcare"])).toBe(true);
    expect(buyerIndustryMatches("grocery store", ["Education"])).toBe(false);
    expect(buyerIndustryMatches("Manufacturing & B2B", ["manufacturingb2b"])).toBe(true);
  });
});
