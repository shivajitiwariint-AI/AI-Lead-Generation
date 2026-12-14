import { describe, expect, it } from "vitest";
import { INDUSTRY_OPTIONS, canonicalIndustry, formatIndustry } from "@/lib/industry";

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
});
