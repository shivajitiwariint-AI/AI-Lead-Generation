import { z } from "zod";
import { INDUSTRY_OPTIONS, canonicalIndustry, formatIndustry } from "@/lib/industry";

/**
 * Standalone reusable ICP engine.
 *
 * A profile describes the TARGET CUSTOMER, never the selling company: the
 * seller's industry is only a snapshot for reporting. Query generation is
 * deterministic and bounded, and every query carries its rationale so a
 * preview can explain why it exists.
 */

export const ICP_QUERY_MODES = [
  "business",
  "requirement",
  "rfp",
  "tender",
  "supplier",
  "distributor",
  "product",
  "customer",
] as const;
export type IcpQueryMode = (typeof ICP_QUERY_MODES)[number];

export const ICP_STATUSES = ["draft", "approved", "archived"] as const;
export type IcpStatus = (typeof ICP_STATUSES)[number];

const text = z.string().trim().min(1).max(200);
const list = (max = 30) => z.array(text).max(max);

export const icpLocationSchema = z
  .object({
    country: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    locality: z.string().trim().max(100).optional(),
  })
  .refine((value) => Object.values(value).some(Boolean), "A location needs at least one part");

export const icpInput = z
  .object({
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(3000).optional().nullable(),
    targetIndustries: z.array(z.string().max(100)).min(1).max(10),
    subIndustries: list().optional(),
    businessModel: z.enum(["b2b", "b2c", "both"]).optional().nullable(),
    companySize: z.string().trim().max(50).optional().nullable(),
    locations: z.array(icpLocationSchema).max(20).optional(),
    problems: list().optional(),
    requirements: list().optional(),
    intentSignals: list().optional(),
    positiveKeywords: list().optional(),
    negativeKeywords: list(50).optional(),
    excludedIndustries: z.array(z.string().max(100)).max(10).optional(),
    sources: list().optional(),
    minEvidence: z.number().int().min(0).max(100).optional(),
    qualification: z.record(z.string(), z.any()).optional(),
    scoreThreshold: z.number().int().min(0).max(100).optional(),
    contactEligibility: z.record(z.string(), z.any()).optional(),
    products: z.array(z.string().trim().max(200)).max(50).optional(),
    status: z.enum(ICP_STATUSES).optional(),
  })
  .superRefine((value, ctx) => {
    const targets = new Set(value.targetIndustries.map((industry) => canonicalIndustry(industry)));
    if (targets.size !== value.targetIndustries.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Target industries must be unique" });
    }
    for (const excluded of value.excludedIndustries ?? []) {
      if (targets.has(canonicalIndustry(excluded))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `"${excluded}" cannot be both a target and an excluded industry`,
        });
      }
    }
  });

export type IcpInput = z.infer<typeof icpInput>;

export interface IcpRecord {
  id: string;
  version: number;
  tenantId: string;
  name: string;
  sellerIndustry?: string | null;
  targetIndustries: string[];
  subIndustries?: string[];
  locations?: Array<{ country?: string; state?: string; city?: string; locality?: string }>;
  problems?: string[];
  requirements?: string[];
  intentSignals?: string[];
  positiveKeywords?: string[];
  negativeKeywords?: string[];
  excludedIndustries?: string[];
  products?: string[];
  scoreThreshold?: number;
  status?: string;
}

export interface IcpQuery {
  query: string;
  mode: IcpQueryMode;
  targetIndustry: string;
  product: string | null;
  location: string | null;
  rationale: string;
}

export interface IcpQueryPlan {
  version: number;
  icpId: string;
  icpName: string;
  mode: IcpQueryMode;
  sellerIndustry: string | null;
  targetIndustries: string[];
  negativeKeywords: string[];
  queries: IcpQuery[];
  capped: boolean;
}

const MODE_TEMPLATES: Record<IcpQueryMode, string[]> = {
  business: ["{product} for {industry} companies in {location}", "{industry} business needing {problem} in {location}"],
  requirement: ["{product} requirement {industry} {location}", "{industry} company looking for {product} {location}"],
  rfp: ["{product} RFP {industry} {location}", "{industry} request for proposal {product}"],
  tender: ["{product} tender {industry} {location}", "{industry} procurement tender {product}"],
  supplier: ["{product} supplier for {industry} {location}", "{industry} supplier requirement {product}"],
  distributor: ["{product} distributor {industry} {location}", "{industry} channel partner {product}"],
  product: ["buy {product} {industry} {location}", "{product} vendor for {industry}"],
  customer: ["{industry} customers for {product} {location}", "{industry} buyer {product}"],
};

function locationLabel(location: {
  country?: string;
  state?: string;
  city?: string;
  locality?: string;
}): string | null {
  const parts = [location?.locality, location?.city, location?.state, location?.country].filter(Boolean);
  return parts.length ? String(parts[0]) : null;
}

function unique(values: Array<string | null | undefined>, max = 100): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = String(value ?? "").trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** A query is dropped when it contains any negative keyword. */
export function queryExcluded(query: string, negativeKeywords: string[]): boolean {
  const haystack = ` ${query.toLowerCase()} `;
  return negativeKeywords.some((keyword) => {
    const needle = keyword.trim().toLowerCase();
    return needle.length > 1 && haystack.includes(needle);
  });
}

/**
 * Deterministic, bounded query expansion from an approved ICP.
 *
 * Target industries come from the ICP. The seller's industry is never used as
 * a target (a Software & IT company can target manufacturers).
 */
export function generateIcpQueries(params: {
  icp: IcpRecord;
  products?: string[];
  location?: string | null;
  mode?: IcpQueryMode;
  maxQueries?: number;
}): IcpQueryPlan {
  const { icp } = params;
  const mode: IcpQueryMode = params.mode && ICP_QUERY_MODES.includes(params.mode) ? params.mode : "business";
  const maxQueries = Math.min(Math.max(params.maxQueries ?? 8, 1), 12);

  const excluded = unique([
    ...(icp.excludedIndustries ?? []).map((industry) => formatIndustry(industry)),
    ...(icp.negativeKeywords ?? []),
  ], 50);
  const targetIndustries = unique(
    (icp.targetIndustries ?? [])
      .map((industry) => canonicalIndustry(industry))
      .filter((industry) => industry && !(icp.excludedIndustries ?? []).map(canonicalIndustry).includes(industry))
  , 10);
  const products = unique(
    (params.products && params.products.length ? params.products : icp.products ?? []),
    5
  );
  const locations = unique(
    [params.location ?? null, ...(icp.locations ?? []).map((location) => locationLabel(location as any))],
    3
  );
  const problems = unique([...(icp.problems ?? []), ...(icp.intentSignals ?? []), ...(icp.positiveKeywords ?? [])], 5);

  const queries: IcpQuery[] = [];
  const templates = MODE_TEMPLATES[mode];
  for (const industryKey of targetIndustries) {
    const industry = formatIndustry(industryKey);
    for (let index = 0; index < Math.max(1, Math.min(products.length, 2)); index++) {
      const product = products[index] ?? "business software";
      const location = locations[index % Math.max(locations.length, 1)] ?? "";
      const problem = problems[index % Math.max(problems.length, 1)] ?? "their business requirements";
      const template = templates[index % templates.length];
      const query = template
        .replace("{product}", product)
        .replace("{industry}", industry)
        .replace("{location}", location)
        .replace("{problem}", problem)
        .replace(/\s{2,}/g, " ")
        .replace(/\s+(in|for)\s*$/i, "")
        .trim();
      const rationale = `Target customer industry "${industry}"${product ? ` matched to product "${product}"` : ""}${location ? ` in ${location}` : ""} (${mode} mode).`;
      if (queryExcluded(query, excluded)) continue;
      if (queries.some((entry) => entry.query.toLowerCase() === query.toLowerCase())) continue;
      queries.push({
        query,
        mode,
        targetIndustry: industryKey,
        product: product === "business software" ? null : product,
        location: location || null,
        rationale,
      });
      if (queries.length >= maxQueries) break;
    }
    if (queries.length >= maxQueries) break;
  }

  return {
    version: icp.version,
    icpId: icp.id,
    icpName: icp.name,
    mode,
    sellerIndustry: icp.sellerIndustry ? canonicalIndustry(icp.sellerIndustry) : null,
    targetIndustries,
    negativeKeywords: excluded,
    queries,
    capped: queries.length >= maxQueries,
  };
}

export interface IcpSearchMergeInput {
  id: string;
  name?: string;
  version: number;
  targetIndustries: string[];
  locations?: IcpRecord["locations"];
  positiveKeywords?: string[];
  negativeKeywords?: string[];
  products?: string[];
  scoreThreshold?: number;
}

export interface MergeableSearch {
  products: string[];
  buyer: string;
  buyerIndustries?: string[];
  location: string;
  keywords: string[];
  exclude: string[];
}

export interface MergedSearch extends MergeableSearch {
  icpIds: string[];
  icpVersions: Array<{ id: string; version: number }>;
}

/**
 * Merge approved ICPs into an existing search input. Existing explicit values
 * win; ICPs fill the rest. Never mutates the input. The ICP ids/versions are
 * returned so the search execution can record which profile version ran.
 */
export function applyIcpsToSearch<T extends MergeableSearch>(
  icps: IcpSearchMergeInput[],
  search: T
): T & { icpIds: string[]; icpVersions: Array<{ id: string; version: number }> } {
  const active = icps.filter((icp) => icp);
  const icpProducts = unique(active.flatMap((icp) => icp.products ?? []), 20);
  const icpKeywords = unique(active.flatMap((icp) => icp.positiveKeywords ?? []), 30);
  const icpExclude = unique(active.flatMap((icp) => icp.negativeKeywords ?? []), 30);
  const icpLocations = unique(
    active.flatMap((icp) => (icp.locations ?? []).map((location) => location.city || location.state || location.country || "")),
    5
  );
  const icpBuyer = active[0]?.targetIndustries?.[0]
    ? formatIndustry(active[0].targetIndustries[0])
    : "";
  // ALL approved ICP target industries (not just the first) drive buyer
  // qualification via canonical industry matching.
  const icpBuyerIndustries = unique(
    active.flatMap((icp) => (icp.targetIndustries ?? []).map((industry) => formatIndustry(industry))),
    20
  );

  const mergedProducts = unique([...search.products, ...icpProducts], 20);
  const merged: MergeableSearch = {
    products: mergedProducts,
    buyer: search.buyer || icpBuyer,
    buyerIndustries: search.buyerIndustries?.length ? search.buyerIndustries : icpBuyerIndustries,
    location: search.location || icpLocations[0] || "",
    keywords: unique([...search.keywords, ...icpKeywords], 40),
    exclude: unique([...search.exclude, ...icpExclude], 40),
  };
  return {
    ...search,
    ...merged,
    icpIds: active.map((icp) => icp.id),
    icpVersions: active.map((icp) => ({ id: icp.id, version: icp.version })),
  };
}

/** Products of an ICP that are not in the tenant catalogue. */
export function unknownIcpProducts(
  products: string[],
  catalogue: string[]
): string[] {
  const known = new Set(catalogue.map((item) => item.toLowerCase()));
  return products.filter((product) => !known.has(product.toLowerCase()));
}

/** Human-readable summary used by previews. */
export function summarizeIcpPlan(plan: IcpQueryPlan): string {
  if (plan.queries.length === 0) {
    return `No query could be generated for "${plan.icpName}" (check target industries and negative keywords).`;
  }
  return `${plan.queries.length} query(ies) for ${plan.targetIndustries
    .map((industry) => formatIndustry(industry))
    .join(", ")} targeting ${plan.icpName} v${plan.version}.`;
}

export { INDUSTRY_OPTIONS };
