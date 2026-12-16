import { canonicalIndustry, formatIndustry } from "@/lib/industry";

/**
 * Unified tenant business context.
 *
 * One resolver combines the existing CompanyProfile fields (industry, website,
 * description, products, services, properties, sales objectives, target
 * market), approved ICP versions, authorized sources and tenant policies.
 * It only reads and normalizes existing data - nothing is invented, written or
 * approved here - and it is shared by the API, the suggestion engine and the
 * discovery search planning.
 */

export type CatalogueItem = {
  name: string;
  description: string | null;
  keywords: string[];
  features: string[];
  industry: string | null;
  targetCustomer: string | null;
  problemSolved: string | null;
  active: boolean;
  currency: string | null;
};

export type IcpLocation = { locality?: string; city?: string; state?: string; country?: string };

export type IcpContext = {
  id: string;
  name: string;
  version: number;
  status: string;
  targetIndustries: string[];
  locations: IcpLocation[];
  positiveKeywords: string[];
  negativeKeywords: string[];
  products: string[];
  scoreThreshold: number | null;
  companySize: string | null;
};

export type SourceContext = {
  id: string;
  name: string;
  sourceType: string;
  approved: boolean;
  url: string | null;
};

export type TenantPolicyContext = {
  markets?: string[];
  delivery?: string[];
  contractTypes?: string[];
  currencies?: string[];
  languages?: string[];
  remote?: boolean;
};

export type CompanyRecord = {
  industry?: string | null;
  website?: string | null;
  description?: string | null;
  products?: unknown;
  services?: unknown;
  properties?: unknown;
  salesObjectives?: unknown;
  targetMarket?: unknown;
};

export type CompletenessSection = {
  key: string;
  label: string;
  status: "complete" | "partial" | "missing";
  detail: string;
  impact: string;
};

export type BusinessContext = {
  industry: string;
  industryLabel: string;
  website: string | null;
  description: string | null;
  segments: string[];
  locations: string[];
  companySizes: string[];
  notes: string | null;
  products: CatalogueItem[];
  services: CatalogueItem[];
  properties: Array<{ key: string; value: string }>;
  objectives: Array<{ objective: string; targetMetric?: string; horizon?: string }>;
  approvedIcps: IcpContext[];
  authorizedSources: SourceContext[];
  policies: {
    markets: string[];
    delivery: string[];
    contractTypes: string[];
    currencies: string[];
    languages: string[];
    remote: boolean;
  };
  searchSignals: string[];
  /** Company-derived signals used to shape queries (never a hard filter). */
  planningSignals: string[];
  negativeSignals: string[];
  completeness: { score: number; sections: CompletenessSection[] };
};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? Array.from(
        new Set(
          value
            .map((item) =>
              typeof item === "string"
                ? item.trim()
                : item && typeof item === "object"
                  ? String((item as { name?: unknown }).name ?? "").trim()
                  : ""
            )
            .filter(Boolean)
        )
      )
    : [];

const recordStrings = (value: unknown, key: string): string[] => {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => (item && typeof item === "object" ? String((item as Record<string, unknown>)[key] ?? "").trim() : ""))
        .filter(Boolean)
    )
  );
};

function catalogue(value: unknown): CatalogueItem[] {
  if (!Array.isArray(value)) return [];
  const items: CatalogueItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = String(item.name ?? "").trim();
    if (!name) continue;
    items.push({
      name,
      description: String(item.description ?? "").trim() || null,
      keywords: strings(item.keywords),
      features: strings(item.features),
      industry: String(item.industry ?? "").trim() || null,
      targetCustomer: String(item.targetCustomer ?? "").trim() || null,
      problemSolved: String(item.problemSolved ?? "").trim() || null,
      active: item.active !== false,
      currency: String(item.currency ?? "").trim() || null,
    });
  }
  return items;
}

function properties(value: unknown): Array<{ key: string; value: string }> {
  if (!Array.isArray(value)) return [];
  const pairs: Array<{ key: string; value: string }> = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const key = String(item.key ?? "").trim();
    const entry = String(item.value ?? "").trim();
    if (key && entry) pairs.push({ key, value: entry });
  }
  return pairs;
}

function objectives(value: unknown): Array<{ objective: string; targetMetric?: string; horizon?: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (typeof raw === "string" && raw.trim()) return [{ objective: raw.trim() }];
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const objective = String(item.objective ?? "").trim();
    if (!objective) return [];
    const targetMetric = String(item.targetMetric ?? "").trim();
    const horizon = String(item.horizon ?? "").trim();
    return [{ objective, ...(targetMetric ? { targetMetric } : {}), ...(horizon ? { horizon } : {}) }];
  });
}

const uniq = (values: Array<string | null | undefined>, max = 200): string[] => {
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
};

const MARKET_KEY = /market|country|countries|region|geograph|location/i;
const DELIVERY_KEY = /delivery|remote|onsite|on-site|hybrid|engagement/i;
const CONTRACT_KEY = /contract|engagement|billing|pricing model/i;
const CURRENCY_KEY = /currenc|price|billing/i;
const LANGUAGE_KEY = /language|locale/i;
const SIGNAL_KEY = /keyword|signal|capabilit|technolog|market|segment|customer|industry|language|currency|delivery|contract/i;
const NEGATIVE_KEY = /negative|exclude|avoid|disqualif/i;

const locationLabel = (location: IcpLocation) =>
  [location.locality, location.city, location.state, location.country].filter(Boolean).join(", ");

/**
 * Normalized sales-objective text for agent prompts. All AI agents must use
 * this (via the resolver) instead of reading `salesObjectives` directly, so
 * string and object forms are handled identically everywhere (M17).
 */
export function salesObjectiveText(company: CompanyRecord | null | undefined): string {
  return resolveBusinessContext({ company })
    .objectives.map((entry) => entry.objective)
    .filter(Boolean)
    .join("; ");
}

/**
 * Prompt-ready business-context lines for AI agents (qualification, research,
 * email, orchestrator). Planning signals are context only - never a hard
 * filter - and unknown fields are omitted, never invented.
 */
export function businessContextPromptLines(company: CompanyRecord | null | undefined): string[] {
  const context = resolveBusinessContext({ company });
  const objectivesText = context.objectives.map((entry) => entry.objective).filter(Boolean).join("; ");
  return [
    `Company industry: ${context.industryLabel}`,
    context.segments.length ? `Target segments: ${context.segments.join(", ")}` : null,
    context.locations.length ? `Target locations: ${context.locations.join(", ")}` : null,
    context.policies.markets.length ? `Target markets: ${context.policies.markets.join(", ")}` : null,
    context.policies.delivery.length ? `Delivery models: ${context.policies.delivery.join(", ")}` : null,
    objectivesText ? `Sales objectives: ${objectivesText}` : null,
    context.planningSignals.length
      ? `Planning signals (context only): ${context.planningSignals.slice(0, 12).join(", ")}`
      : null,
  ].filter((line): line is string => !!line);
}

export function resolveBusinessContext(input: {
  company?: CompanyRecord | null;
  icps?: IcpContext[];
  sources?: SourceContext[];
  policies?: TenantPolicyContext;
}): BusinessContext {
  const company = input.company ?? {};
  const target = (company.targetMarket ?? {}) as Record<string, unknown>;
  const products = catalogue(company.products);
  const services = catalogue(company.services);
  const props = properties(company.properties);
  const goals = objectives(company.salesObjectives);
  const approvedIcps = (input.icps ?? []).filter((icp) => icp.status === "approved");
  const authorizedSources = (input.sources ?? []).filter((source) => source.approved);
  const segments = uniq([...strings(target.segments), ...recordStrings(company.salesObjectives, "segment")]);
  const locations = strings(target.locations);
  const companySizes = strings(target.companySizes);
  const notes = String(target.notes ?? "").trim() || null;
  const explicit = input.policies ?? {};
  const propertyValues = (pattern: RegExp) =>
    props
      .filter((property) => pattern.test(property.key))
      .flatMap((property) => [property.value, ...property.value.split(/[,;]/).map((part) => part.trim()).filter(Boolean)]);

  const markets = uniq([...(explicit.markets ?? []), ...locations, ...propertyValues(MARKET_KEY)]);
  const delivery = uniq([...(explicit.delivery ?? []), ...propertyValues(DELIVERY_KEY)]);
  const contractTypes = uniq([...(explicit.contractTypes ?? []), ...propertyValues(CONTRACT_KEY)]);
  const currencies = uniq([
    ...(explicit.currencies ?? []),
    ...products.map((product) => product.currency),
    ...services.map((service) => service.currency),
    ...propertyValues(CURRENCY_KEY),
  ]);
  const languages = uniq([...(explicit.languages ?? []), ...propertyValues(LANGUAGE_KEY)]);
  const remote = explicit.remote ?? delivery.some((model) => /remote/i.test(model));

  const searchSignals = uniq(
    [
      ...products.filter((item) => item.active).flatMap((item) => [item.name, ...item.keywords, ...item.features]),
      ...services.filter((item) => item.active).flatMap((item) => [item.name, ...item.keywords, ...item.features]),
      ...segments,
      ...props.filter((property) => SIGNAL_KEY.test(property.key)).map((property) => property.value),
      ...approvedIcps.flatMap((icp) => icp.positiveKeywords),
    ],
    120
  );
  const negativeSignals = uniq(
    [
      ...props.filter((property) => NEGATIVE_KEY.test(property.key)).map((property) => property.value),
      ...approvedIcps.flatMap((icp) => icp.negativeKeywords),
    ],
    80
  );

  const industry = canonicalIndustry(company.industry) || "custom";
  const industryLabel = formatIndustry(industry);
  const section = (
    key: string,
    label: string,
    present: number,
    total: number,
    detail: string,
    impact: string
  ): CompletenessSection => ({
    key,
    label,
    status: present >= total ? "complete" : present > 0 ? "partial" : "missing",
    detail,
    impact,
  });
  const sections: CompletenessSection[] = [
    section(
      "identity",
      "Company identity",
      [company.industry, company.website, company.description].filter(Boolean).length,
      3,
      [company.industry ? industryLabel : "industry missing", company.website ? "website set" : "website missing", company.description ? "description set" : "description missing"].join(" · "),
      "Drives buyer matching, industry template and website intelligence."
    ),
    section(
      "products",
      "Products",
      products.length ? 1 : 0,
      1,
      `${products.length} product(s), ${products.filter((item) => item.active).length} active`,
      "Used for product matching and ICP product links."
    ),
    section(
      "services",
      "Services",
      services.length ? 1 : 0,
      1,
      `${services.length} service(s)`,
      "Used by offer matching and proposal context."
    ),
    section(
      "targetMarket",
      "Target market",
      [segments.length, locations.length].filter(Boolean).length,
      2,
      [segments.length ? `${segments.length} segment(s)` : "segments missing", locations.length ? `${locations.length} location(s)` : "locations missing"].join(" · "),
      "Feeds query generation, buyer segments and country scheduling."
    ),
    section(
      "properties",
      "Business properties",
      props.length ? 1 : 0,
      1,
      `${props.length} property value(s)`,
      "Delivery models, markets, currencies and languages are read from here."
    ),
    section(
      "objectives",
      "Sales objectives",
      goals.length ? 1 : 0,
      1,
      `${goals.length} objective(s)`,
      "Used as search objective and by qualification/outreach agents."
    ),
    section(
      "icps",
      "Approved ICPs",
      approvedIcps.length ? 1 : 0,
      1,
      `${approvedIcps.length} approved of ${(input.icps ?? []).length}`,
      "Controls target industries, keywords, thresholds and product scope."
    ),
    section(
      "sources",
      "Authorized sources",
      authorizedSources.length ? 1 : 0,
      1,
      `${authorizedSources.length} authorized source(s)`,
      "Only these can be retrieved by Smart Discovery."
    ),
  ];
  const points = sections.reduce(
    (total, entry) => total + (entry.status === "complete" ? 100 : entry.status === "partial" ? 50 : 0),
    0
  );
  return {
    industry,
    industryLabel,
    website: company.website ?? null,
    description: company.description ?? null,
    segments,
    locations,
    companySizes,
    notes,
    products,
    services,
    properties: props,
    objectives: goals,
    approvedIcps,
    authorizedSources,
    policies: { markets, delivery, contractTypes, currencies, languages, remote },
    searchSignals,
    planningSignals: uniq(
      [...segments, ...props.filter((property) => SIGNAL_KEY.test(property.key)).map((property) => property.value)],
      40
    ),
    negativeSignals,
    completeness: { score: Math.round(points / sections.length), sections },
  };
}
