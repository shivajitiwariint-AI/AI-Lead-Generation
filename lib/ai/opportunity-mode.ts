import { normalize } from "@/lib/ai/discovery-strategy";
import type { SmartCandidate } from "@/lib/ai/smart-discovery";

/**
 * Business-facing classification for direct customer discovery.
 *
 * A: explicit buyer requirement, B: potential business customer,
 * C: website improvement prospect, D: international outsourcing opportunity.
 * It reuses the qualification output - a website problem or ICP match is a
 * signal, never proof of purchasing intent.
 */
export type BusinessOpportunityMode =
  | "explicit_requirement"
  | "potential_customer"
  | "website_prospect"
  | "international_outsourcing";

export const BUSINESS_OPPORTUNITY_LABELS: Record<BusinessOpportunityMode, string> = {
  explicit_requirement: "Explicit buyer requirement",
  potential_customer: "Potential business customer",
  website_prospect: "Website improvement prospect",
  international_outsourcing: "International outsourcing opportunity",
};

export function opportunityMode(
  candidate: Pick<SmartCandidate, "classification" | "kind" | "location">,
  options: { remote?: boolean; targetLocation?: string } = {}
): BusinessOpportunityMode {
  if (candidate.classification.startsWith("explicit")) return "explicit_requirement";
  if (candidate.kind === "website") return "website_prospect";
  const target = normalize(options.targetLocation ?? "");
  const buyer = normalize(candidate.location ?? "");
  const outsideTarget = !!target && !!buyer && !buyer.includes(target);
  if (options.remote && outsideTarget) return "international_outsourcing";
  return "potential_customer";
}
