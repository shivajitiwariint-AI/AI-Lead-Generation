import { productTokens } from "@/lib/ai/discovery-strategy";
import type { BusinessContext } from "@/lib/business-context";

/**
 * Deterministic business-setup suggestions.
 *
 * Every suggestion is derived from data the tenant already entered (catalogue,
 * approved ICPs, properties, target market) or from the platform's registered
 * industry template. Nothing is invented and nothing is saved here: the UI
 * previews suggestions, the owner applies them to the existing form and the
 * normal "Save profile" approval writes them.
 */

export type SuggestionApply =
  | { field: "description" }
  | { field: "targetMarket"; key: "segments" | "locations" | "companySizes" }
  | { field: "salesObjectives" }
  | { field: "properties" }
  | { field: "catalogue"; key: "products" | "services"; name: string };

export type BusinessSuggestion = {
  id: string;
  section: "Company" | "Target market" | "Products and services" | "ICP" | "Search" | "AI instructions";
  label: string;
  value: string | string[] | Array<{ objective: string }> | Array<{ key: string; value: string }>;
  rationale: string;
  source: "catalogue" | "icp" | "profile" | "industry_template";
  appliesTo: "company" | "icp" | "info";
  apply?: SuggestionApply;
};

const uniq = (values: string[], max = 30) =>
  Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).slice(0, max);

export function suggestBusinessSetup(
  context: BusinessContext,
  options: { industrySignals?: string[]; industryNegative?: string[] } = {}
): BusinessSuggestion[] {
  const suggestions: BusinessSuggestion[] = [];
  const activeProducts = context.products.filter((item) => item.active);
  const activeServices = context.services.filter((item) => item.active);
  const icpIndustries = uniq(
    context.approvedIcps.flatMap((icp) => icp.targetIndustries.map((industry) => industry.replace(/([a-z])([A-Z])/g, "$1 $2")))
  );
  const icpLocations = uniq(
    context.approvedIcps.flatMap((icp) =>
      icp.locations
        .map((location) => [location.locality, location.city, location.state, location.country].filter(Boolean).join(", "))
        .filter(Boolean)
    )
  );

  if (!context.description && (activeProducts.length || activeServices.length)) {
    const names = uniq([...activeProducts.map((item) => item.name), ...activeServices.map((item) => item.name)], 5);
    suggestions.push({
      id: "description",
      section: "Company",
      label: "Company description",
      value: `${context.industryLabel} business offering ${names.join(", ")}.`,
      rationale: "Assembled only from the names already in your catalogue.",
      source: "catalogue",
      appliesTo: "company",
      apply: { field: "description" },
    });
  }
  if (!context.segments.length && icpIndustries.length) {
    suggestions.push({
      id: "segments",
      section: "Target market",
      label: "Target segments",
      value: icpIndustries,
      rationale: "Taken from the target industries of your approved ICPs.",
      source: "icp",
      appliesTo: "company",
      apply: { field: "targetMarket", key: "segments" },
    });
  }
  if (!context.locations.length && icpLocations.length) {
    suggestions.push({
      id: "locations",
      section: "Target market",
      label: "Target locations",
      value: icpLocations,
      rationale: "Taken from the locations of your approved ICPs.",
      source: "icp",
      appliesTo: "company",
      apply: { field: "targetMarket", key: "locations" },
    });
  }
  if (!context.companySizes.length) {
    const sizes = uniq(context.approvedIcps.map((icp) => icp.companySize ?? "").filter(Boolean));
    if (sizes.length) {
      suggestions.push({
        id: "companySizes",
        section: "Target market",
        label: "Preferred customer size",
        value: sizes,
        rationale: "Taken from your approved ICP settings.",
        source: "icp",
        appliesTo: "company",
        apply: { field: "targetMarket", key: "companySizes" },
      });
    }
  }
  if (!context.objectives.length && activeProducts.length) {
    suggestions.push({
      id: "objectives",
      section: "Company",
      label: "Sales objectives",
      value: activeProducts.slice(0, 3).map((item) => ({ objective: `Generate qualified opportunities for ${item.name}` })),
      rationale: "One generic objective per active product; edit or replace them as you wish.",
      source: "catalogue",
      appliesTo: "company",
      apply: { field: "salesObjectives" },
    });
  }
  for (const key of ["products", "services"] as const) {
    const items = key === "products" ? activeProducts : activeServices;
    for (const item of items) {
      if (item.keywords.length) continue;
      const keywords = uniq([item.name, ...item.features, ...productTokens(item.name)], 10);
      if (!keywords.length) continue;
      suggestions.push({
        id: `${key}-${item.name}-keywords`,
        section: "Products and services",
        label: `${item.name} · search keywords`,
        value: keywords,
        rationale: "Built from the item name and features you already entered.",
        source: "catalogue",
        appliesTo: "company",
        apply: { field: "catalogue", key, name: item.name },
      });
    }
  }
  const existingCurrency = context.properties.some((property) => /currenc/i.test(property.key));
  if (!existingCurrency && context.policies.currencies.length) {
    suggestions.push({
      id: "currencies",
      section: "Company",
      label: "Supported currencies",
      value: [{ key: "currencies", value: context.policies.currencies.join(", ") }],
      rationale: "Currencies already present on your catalogue items.",
      source: "catalogue",
      appliesTo: "company",
      apply: { field: "properties" },
    });
  }
  const linked = new Set(context.approvedIcps.flatMap((icp) => icp.products));
  for (const item of activeProducts.filter((product) => !linked.has(product.name)).slice(0, 5)) {
    suggestions.push({
      id: `icp-${item.name}`,
      section: "ICP",
      label: `ICP for ${item.name}`,
      value: `No approved ICP is linked to ${item.name}. Create or link one on the ICP Profiles page.`,
      rationale: "Products without an ICP cannot use ICP-specific buyers, keywords or thresholds.",
      source: "icp",
      appliesTo: "icp",
    });
  }
  if (options.industrySignals?.length) {
    suggestions.push({
      id: "intent-signals",
      section: "Search",
      label: "Buying intent signals",
      value: options.industrySignals,
      rationale: "Registered industry template defaults; review before using them in an ICP.",
      source: "industry_template",
      appliesTo: "icp",
    });
  }
  if (options.industryNegative?.length) {
    suggestions.push({
      id: "negative-keywords",
      section: "Search",
      label: "Negative keywords",
      value: options.industryNegative,
      rationale: "Registered industry template exclusions (for example job vacancies).",
      source: "industry_template",
      appliesTo: "icp",
    });
  }
  const instructionLines = [
    `Business context (tenant-approved): industry ${context.industryLabel}`,
    activeProducts.length ? `products ${activeProducts.map((item) => item.name).join(", ")}` : null,
    activeServices.length ? `services ${activeServices.map((item) => item.name).join(", ")}` : null,
    context.policies.markets.length ? `markets ${context.policies.markets.join(", ")}` : null,
    context.policies.delivery.length ? `delivery ${context.policies.delivery.join(", ")}` : null,
    context.approvedIcps.length ? `approved ICPs ${context.approvedIcps.map((icp) => icp.name).join(", ")}` : null,
  ].filter(Boolean);
  suggestions.push({
    id: "agent-instructions",
    section: "AI instructions",
    label: "Runtime business context for agents",
    value: instructionLines.join(". ") + ".",
    rationale: "Generated from the same resolved context every agent reads; no tenant-specific hardcoding.",
    source: "profile",
    appliesTo: "info",
  });
  return suggestions;
}
