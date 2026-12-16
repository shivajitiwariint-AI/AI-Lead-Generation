// Shared industry labels + helpers.
// Stored values are lowercase and underscore-free (e.g. "softwareit").
// Legacy underscore values are still mapped so old records render correctly.

export const INDUSTRY_LABELS: Record<string, string> = {
  softwareit: "Software & IT",
  software_it: "Software & IT",
  realestate: "Real Estate",
  real_estate: "Real Estate",
  travelhospitality: "Travel & Hospitality",
  travel_hospitality: "Travel & Hospitality",
  retailwholesale: "Retail & Wholesale",
  retail_wholesale: "Retail & Wholesale",
  education: "Education",
  healthcare: "Healthcare",
  financeinsurance: "Finance & Insurance",
  finance_insurance: "Finance & Insurance",
  professionalservices: "Professional Services",
  professional_services: "Professional Services",
  manufacturingb2b: "Manufacturing & B2B",
  manufacturing_b2b: "Manufacturing & B2B",
  custom: "Other / Custom",
};

/** Canonical options for pickers, in display order. */
export const INDUSTRY_OPTIONS: { value: string; label: string }[] = [
  { value: "softwareit", label: "Software & IT" },
  { value: "realestate", label: "Real Estate" },
  { value: "retailwholesale", label: "Retail & Wholesale" },
  { value: "education", label: "Education" },
  { value: "healthcare", label: "Healthcare" },
  { value: "travelhospitality", label: "Travel & Hospitality" },
  { value: "financeinsurance", label: "Finance & Insurance" },
  { value: "professionalservices", label: "Professional Services" },
  { value: "manufacturingb2b", label: "Manufacturing & B2B" },
  { value: "custom", label: "Other / Custom" },
];

/** Keep stored legacy values intact. Unknown custom codes never inherit a built-in strategy. */
export function canonicalIndustry(value?: string | null): string {
  const key = (value ?? "").normalize("NFKC").trim().toLowerCase();
  const compact = key.replace(/[\s_&/-]+/g, "");
  if (compact === "othercustom" || compact === "other") return "custom";
  return INDUSTRY_OPTIONS.find(option => option.value === compact)?.value ?? key;
}

export function formatIndustry(value?: string | null): string {
  if (!value) return "—";
  const clean = value.trim();
  if (!clean) return "—";
  // Try direct lookup first (covers both clean and legacy underscore keys).
  const selected = INDUSTRY_OPTIONS.find(o => o.value === canonicalIndustry(clean));
  if (selected) return selected.label;
  // Fall back to underscore removal + Title Case.
  return clean.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Map free-text buyer industry/category wording (e.g. directory categories
 * such as "grocery store" or "college university") to one of the ten
 * canonical industries. Returns null when no confident mapping exists -
 * unknown stays unknown, never guessed.
 */
const BUYER_INDUSTRY_RULES: Array<{ industry: string; phrases: string[] }> = [
  { industry: "realestate", phrases: ["real estate", "property management", "realty", "home developer", "housing developer", "property dealer"] },
  { industry: "education", phrases: ["school", "college", "university", "education", "tutoring", "preschool", "training institute"] },
  { industry: "healthcare", phrases: ["hospital", "clinic", "health care", "healthcare", "pharmacy", "dental", "medical", "pharmaceutical"] },
  { industry: "travelhospitality", phrases: ["hotel", "restaurant", "resort", "travel", "hospitality", "cafe", "bakery", "event planning"] },
  { industry: "financeinsurance", phrases: ["bank", "banking", "financial", "insurance", "credit union", "fintech"] },
  { industry: "manufacturingb2b", phrases: ["manufacturer", "manufacturing", "factory", "industrial"] },
  { industry: "retailwholesale", phrases: ["grocery", "clothing", "shopping", "retail", "wholesale", "supermarket", "store"] },
  { industry: "professionalservices", phrases: ["professional service", "consulting", "consultancy", "marketing agency", "advertising agency", "accounting", "legal service"] },
  { industry: "softwareit", phrases: ["software", "information technology", "it service", "computer service"] },
];

export function canonicalBuyerIndustryKey(value?: string | null): string | null {
  const direct = canonicalIndustry(value);
  if (INDUSTRY_OPTIONS.some((o) => o.value === direct)) return direct;
  const text = ` ${(value ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (!text.trim()) return null;
  for (const rule of BUYER_INDUSTRY_RULES) {
    if (rule.phrases.some((phrase) => text.includes(` ${phrase} `) || text.includes(` ${phrase}s `))) {
      return rule.industry;
    }
  }
  return null;
}

/**
 * True when a stated buyer industry text matches any approved buyer term,
 * either by direct wording or by canonical industry equivalence
 * (e.g. row "grocery store" vs approved "Retail & Wholesale").
 */
export function buyerIndustryMatches(rowIndustry: string, buyerTerms: string[]): boolean {
  const rowKey = canonicalBuyerIndustryKey(rowIndustry);
  const rowNorm = ` ${(rowIndustry ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  return buyerTerms.some((term) => {
    const termKey = canonicalBuyerIndustryKey(term);
    if (rowKey && termKey && rowKey === termKey) return true;
    const termNorm = ` ${(term ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
    return termNorm.trim().length > 0 && rowNorm.includes(termNorm);
  });
}
