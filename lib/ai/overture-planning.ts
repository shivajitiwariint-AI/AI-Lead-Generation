/**
 * Basic ICP-to-Overture query planning for Smart Discovery (Task 3).
 *
 * Derives validated overture.places parameters from the selected approved
 * ICPs and the target location the user/ICP already specifies. Coordinates
 * come only from the curated core-area boxes below (the Noida box is the one
 * accepted live in Task 1); an unresolvable location yields a clear
 * configuration message instead of invented coordinates or a silently
 * broadened search. Full industry/category mapping is Task 4.
 *
 * Pure and client-safe: the Smart Discovery UI and tests share this module.
 */

export type OverturePlan = {
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  country: string;
  locality: string;
  categories: string[];
  maxResults: number;
  timeoutMs: number;
  /** Deterministic idempotency material for one logical planned search. */
  planKey: string;
  matchedLocation: string;
};

export type OverturePlanResult =
  | { ok: true; plan: OverturePlan }
  | { ok: false; reason: "opportunity_type" | "location_unresolved" | "market_mismatch"; message: string };

type KnownLocation = {
  label: string;
  /** Overture locality strings are matched with ILIKE, so use the common local name. */
  locality: string;
  country: string;
  bbox: OverturePlan["bbox"];
  aliases: string[];
};

/** Core-area boxes (not administrative boundaries), each well within worker limits. */
export const KNOWN_LOCATIONS: KnownLocation[] = [
  { label: "Noida", locality: "Noida", country: "IN", bbox: { minLon: 77.28, minLat: 28.5, maxLon: 77.5, maxLat: 28.66 }, aliases: ["noida"] },
  { label: "Greater Noida", locality: "Greater Noida", country: "IN", bbox: { minLon: 77.39, minLat: 28.46, maxLon: 77.61, maxLat: 28.68 }, aliases: ["greater noida"] },
  { label: "Delhi", locality: "Delhi", country: "IN", bbox: { minLon: 77.05, minLat: 28.5, maxLon: 77.37, maxLat: 28.75 }, aliases: ["new delhi", "delhi"] },
  { label: "Gurugram", locality: "Gurugram", country: "IN", bbox: { minLon: 76.9, minLat: 28.38, maxLon: 77.15, maxLat: 28.58 }, aliases: ["gurugram", "gurgaon"] },
  { label: "Ghaziabad", locality: "Ghaziabad", country: "IN", bbox: { minLon: 77.35, minLat: 28.58, maxLon: 77.57, maxLat: 28.76 }, aliases: ["ghaziabad"] },
  { label: "Faridabad", locality: "Faridabad", country: "IN", bbox: { minLon: 77.24, minLat: 28.35, maxLon: 77.46, maxLat: 28.52 }, aliases: ["faridabad"] },
  { label: "Mumbai", locality: "Mumbai", country: "IN", bbox: { minLon: 72.75, minLat: 18.9, maxLon: 72.98, maxLat: 19.15 }, aliases: ["mumbai", "bombay"] },
  { label: "Pune", locality: "Pune", country: "IN", bbox: { minLon: 73.7, minLat: 18.45, maxLon: 73.95, maxLat: 18.65 }, aliases: ["pune"] },
  { label: "Bengaluru", locality: "Bengaluru", country: "IN", bbox: { minLon: 77.45, minLat: 12.85, maxLon: 77.7, maxLat: 13.05 }, aliases: ["bengaluru", "bangalore"] },
  { label: "Hyderabad", locality: "Hyderabad", country: "IN", bbox: { minLon: 78.25, minLat: 17.3, maxLon: 78.55, maxLat: 17.55 }, aliases: ["hyderabad"] },
  { label: "Chennai", locality: "Chennai", country: "IN", bbox: { minLon: 80.15, minLat: 12.92, maxLon: 80.35, maxLat: 13.15 }, aliases: ["chennai", "madras"] },
  { label: "Kolkata", locality: "Kolkata", country: "IN", bbox: { minLon: 88.25, minLat: 22.45, maxLon: 88.48, maxLat: 22.68 }, aliases: ["kolkata", "calcutta"] },
  { label: "Ahmedabad", locality: "Ahmedabad", country: "IN", bbox: { minLon: 72.5, minLat: 22.98, maxLon: 72.68, maxLat: 23.12 }, aliases: ["ahmedabad"] },
  { label: "Jaipur", locality: "Jaipur", country: "IN", bbox: { minLon: 75.7, minLat: 26.78, maxLon: 75.92, maxLat: 26.98 }, aliases: ["jaipur"] },
  { label: "Lucknow", locality: "Lucknow", country: "IN", bbox: { minLon: 80.82, minLat: 26.72, maxLon: 81.02, maxLat: 26.92 }, aliases: ["lucknow"] },
  { label: "Chandigarh", locality: "Chandigarh", country: "IN", bbox: { minLon: 76.7, minLat: 30.65, maxLon: 76.88, maxLat: 30.8 }, aliases: ["chandigarh"] },
  { label: "Indore", locality: "Indore", country: "IN", bbox: { minLon: 75.8, minLat: 22.65, maxLon: 76.0, maxLat: 22.82 }, aliases: ["indore"] },
  { label: "Surat", locality: "Surat", country: "IN", bbox: { minLon: 72.78, minLat: 21.12, maxLon: 72.95, maxLat: 21.28 }, aliases: ["surat"] },
  { label: "Kochi", locality: "Kochi", country: "IN", bbox: { minLon: 76.25, minLat: 9.9, maxLon: 76.42, maxLat: 10.05 }, aliases: ["kochi", "cochin"] },
  { label: "Nagpur", locality: "Nagpur", country: "IN", bbox: { minLon: 78.98, minLat: 21.05, maxLon: 79.18, maxLat: 21.22 }, aliases: ["nagpur"] },
  { label: "London", locality: "London", country: "GB", bbox: { minLon: -0.2, minLat: 51.45, maxLon: 0.05, maxLat: 51.6 }, aliases: ["london"] },
  { label: "Manchester", locality: "Manchester", country: "GB", bbox: { minLon: -2.32, minLat: 53.42, maxLon: -2.15, maxLat: 53.55 }, aliases: ["manchester"] },
  { label: "Birmingham", locality: "Birmingham", country: "GB", bbox: { minLon: -1.98, minLat: 52.42, maxLon: -1.8, maxLat: 52.55 }, aliases: ["birmingham"] },
  { label: "Edinburgh", locality: "Edinburgh", country: "GB", bbox: { minLon: -3.28, minLat: 55.9, maxLon: -3.08, maxLat: 56.02 }, aliases: ["edinburgh"] },
  { label: "New York", locality: "New York", country: "US", bbox: { minLon: -74.05, minLat: 40.65, maxLon: -73.9, maxLat: 40.8 }, aliases: ["new york"] },
  { label: "Austin", locality: "Austin", country: "US", bbox: { minLon: -97.85, minLat: 30.18, maxLon: -97.65, maxLat: 30.38 }, aliases: ["austin"] },
  { label: "San Francisco", locality: "San Francisco", country: "US", bbox: { minLon: -122.52, minLat: 37.7, maxLon: -122.35, maxLat: 37.85 }, aliases: ["san francisco"] },
  { label: "San Jose", locality: "San Jose", country: "US", bbox: { minLon: -121.95, minLat: 37.25, maxLon: -121.75, maxLat: 37.4 }, aliases: ["san jose", "silicon valley"] },
  { label: "Seattle", locality: "Seattle", country: "US", bbox: { minLon: -122.4, minLat: 47.55, maxLon: -122.25, maxLat: 47.68 }, aliases: ["seattle"] },
  { label: "Toronto", locality: "Toronto", country: "CA", bbox: { minLon: -79.55, minLat: 43.62, maxLon: -79.3, maxLat: 43.8 }, aliases: ["toronto"] },
  { label: "Vancouver", locality: "Vancouver", country: "CA", bbox: { minLon: -123.2, minLat: 49.2, maxLon: -123.02, maxLat: 49.32 }, aliases: ["vancouver"] },
  { label: "Sydney", locality: "Sydney", country: "AU", bbox: { minLon: 151.12, minLat: -33.92, maxLon: 151.28, maxLat: -33.8 }, aliases: ["sydney"] },
  { label: "Melbourne", locality: "Melbourne", country: "AU", bbox: { minLon: 144.9, minLat: -37.9, maxLon: 145.08, maxLat: -37.75 }, aliases: ["melbourne"] },
  { label: "Dubai", locality: "Dubai", country: "AE", bbox: { minLon: 55.15, minLat: 25.1, maxLon: 55.38, maxLat: 25.32 }, aliases: ["dubai"] },
  { label: "Abu Dhabi", locality: "Abu Dhabi", country: "AE", bbox: { minLon: 54.32, minLat: 24.38, maxLon: 54.52, maxLat: 24.55 }, aliases: ["abu dhabi"] },
  { label: "Doha", locality: "Doha", country: "QA", bbox: { minLon: 51.45, minLat: 25.25, maxLon: 51.6, maxLat: 25.35 }, aliases: ["doha"] },
  { label: "Singapore", locality: "Singapore", country: "SG", bbox: { minLon: 103.78, minLat: 1.28, maxLon: 103.95, maxLat: 1.45 }, aliases: ["singapore"] },
  { label: "Berlin", locality: "Berlin", country: "DE", bbox: { minLon: 13.32, minLat: 52.45, maxLon: 13.55, maxLat: 52.6 }, aliases: ["berlin"] },
  { label: "Munich", locality: "Munich", country: "DE", bbox: { minLon: 11.47, minLat: 48.08, maxLon: 11.68, maxLat: 48.22 }, aliases: ["munich", "muenchen"] },
  { label: "Amsterdam", locality: "Amsterdam", country: "NL", bbox: { minLon: 4.8, minLat: 52.32, maxLon: 5.0, maxLat: 52.45 }, aliases: ["amsterdam"] },
];

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  india: "IN",
  "united arab emirates": "AE",
  uae: "AE",
  "united kingdom": "GB",
  uk: "GB",
  "united states": "US",
  usa: "US",
  singapore: "SG",
  australia: "AU",
  canada: "CA",
  germany: "DE",
  netherlands: "NL",
};

export function countryCodeFromName(value: string | undefined | null): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^[A-Za-z]{2}$/.test(text)) return text.toUpperCase();
  return COUNTRY_NAME_TO_CODE[text.toLowerCase()] ?? null;
}

function normalizeText(value: string): string {
  return ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/** Resolve a known core-area location from free text; earliest mention wins. */
export function resolveKnownLocation(texts: string[]): KnownLocation | null {
  let best: { entry: KnownLocation; index: number } | null = null;
  for (const text of texts) {
    const haystack = normalizeText(text);
    for (const entry of KNOWN_LOCATIONS) {
      for (const alias of entry.aliases) {
        const index = haystack.indexOf(` ${alias} `);
        if (index >= 0 && (!best || index < best.index)) best = { entry, index };
      }
    }
  }
  return best?.entry ?? null;
}

/**
 * Resolve up to `cap` distinct known locations mentioned across the texts,
 * in mention order (user text first, then ICP locations). Bounded execution:
 * callers enqueue at most `cap` jobs per search.
 */
export function resolveKnownLocations(texts: string[], cap = 3): KnownLocation[] {
  const found: Array<{ entry: KnownLocation; textOrder: number; index: number }> = [];
  texts.forEach((text, textOrder) => {
    const haystack = normalizeText(text);
    for (const entry of KNOWN_LOCATIONS) {
      for (const alias of entry.aliases) {
        const index = haystack.indexOf(` ${alias} `);
        if (index >= 0) found.push({ entry, textOrder, index });
      }
    }
  });
  found.sort((a, b) => a.textOrder - b.textOrder || a.index - b.index);
  const out: KnownLocation[] = [];
  for (const hit of found) {
    if (out.length >= cap) break;
    if (!out.some((entry) => entry.label === hit.entry.label)) out.push(hit.entry);
  }
  return out;
}

/**
 * Basic category mapping to real Overture taxonomy.primary values (verified
 * live against release 2026-11-18.0). Industry rules key off the canonical
 * compact industry codes used across the platform (all ten industries);
 * keyword rules cover product/service hints. Unmapped ICPs send no category
 * filter and let qualification decide. Full mapping is Task 4.
 */
const INDUSTRY_CATEGORY_RULES: Array<{ compact: string; categories: string[] }> = [
  { compact: "softwareit", categories: ["software_development", "information_technology_company", "marketing_agency"] },
  { compact: "realestate", categories: ["real_estate_service", "real_estate_agent", "property_management"] },
  { compact: "retailwholesale", categories: ["shopping", "clothing_store", "electronics_store", "grocery_store"] },
  { compact: "education", categories: ["education", "school", "college_university", "tutoring_service"] },
  { compact: "healthcare", categories: ["hospital", "health_care", "pharmacy"] },
  { compact: "travelhospitality", categories: ["hotel", "restaurant", "travel_service", "resort"] },
  { compact: "financeinsurance", categories: ["financial_service", "bank_or_credit_union", "bank"] },
  { compact: "professionalservices", categories: ["professional_service"] },
  { compact: "manufacturingb2b", categories: ["manufacturer"] },
  // custom: intentionally unfiltered.
];
const CATEGORY_RULES: Array<{ pattern: RegExp; categories: string[] }> = [
  { pattern: /\b(software|website|web|erp|crm|digital|technology|\bit\b|saas|app)\b/, categories: ["software_development", "information_technology_company", "marketing_agency"] },
  { pattern: /\b(health|healthcare|hospitals?|clinics?|medical|pharma|doctors?)\b/, categories: ["hospital", "health_care", "pharmacy"] },
  { pattern: /\b(retail|shop|store|commerce|ecommerce|e commerce)\b/, categories: ["shopping", "clothing_store", "electronics_store"] },
  { pattern: /\b(hotel|hospitality|restaurant|food|cafe|travel)\b/, categories: ["hotel", "restaurant", "travel_service"] },
  { pattern: /\b(real estate|property|housing)\b/, categories: ["real_estate_service", "real_estate_agent"] },
  { pattern: /\b(education|school|college|university|training)\b/, categories: ["education", "school", "college_university"] },
  { pattern: /\b(finance|financial|bank|insurance|fintech)\b/, categories: ["financial_service", "bank"] },
  { pattern: /\b(manufacturing|manufacturer|factory|industry)\b/, categories: ["manufacturer"] },
  { pattern: /\b(consulting|professional|agency|services)\b/, categories: ["professional_service"] },
];

export function overtureCategoriesForHints(hints: string[]): string[] {
  const text = normalizeText(hints.join(" "));
  const compact = text.replace(/[^a-z0-9]/g, "");
  const out: string[] = [];
  const add = (categories: string[]) => {
    for (const category of categories) {
      if (!out.includes(category) && out.length < 10) out.push(category);
    }
  };
  for (const rule of INDUSTRY_CATEGORY_RULES) {
    if (compact.includes(rule.compact)) add(rule.categories);
  }
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(text)) add(rule.categories);
  }
  return out;
}

/** Opportunity types that permit inferred directory prospects. */
export function overturePermittedForTypes(types: string[] = []): boolean {
  if (!types.length || types.includes("all")) return true;
  return types.some((type) => ["direct", "website", "international"].includes(type));
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export type OverturePlanInput = {
  locationText?: string | null;
  icpLocations?: Array<{ locality?: string; city?: string; state?: string; country?: string }>;
  icpIds?: string[];
  targetIndustries?: string[];
  products?: string[];
  keywords?: string[];
  marketScope?: string;
  opportunityTypes?: string[];
  limit?: number;
  homeCountry?: string | null;
};

export type OverturePlansResult =
  | { ok: true; plans: OverturePlan[] }
  | { ok: false; reason: "opportunity_type" | "location_unresolved" | "market_mismatch"; message: string };

/**
 * Plan up to three bounded Overture jobs (one per distinct resolved
 * location, in mention order). Domestic searches only include locations in
 * the company's home country (when known); international/both include all
 * resolved locations. Unresolvable input yields a configuration message.
 */
export function planOvertureJobs(input: OverturePlanInput): OverturePlansResult {
  if (!overturePermittedForTypes(input.opportunityTypes)) {
    return {
      ok: false,
      reason: "opportunity_type",
      message:
        "Overture directory prospects are not used for explicit-demand-only searches (government, freelance or contract). They appear only for direct-customer, website-prospect or all-permitted searches.",
    };
  }

  const locationTexts = [
    input.locationText ?? "",
    ...(input.icpLocations ?? []).map((loc) =>
      [loc.locality, loc.city, loc.state, loc.country].filter(Boolean).join(", ")
    ),
  ].filter((text) => text.trim());
  // An explicit user location overrides ICP locations entirely: retrieval
  // must not silently broaden beyond what the user selected (the Smart
  // run's qualification location is the same user text).
  const userResolved = resolveKnownLocations([input.locationText ?? ""], 3);
  const resolved = userResolved.length ? userResolved : resolveKnownLocations(locationTexts, 3);
  if (!resolved.length) {
    const supported = KNOWN_LOCATIONS.map((entry) => entry.label).join(", ");
    return {
      ok: false,
      reason: "location_unresolved",
      message: `Overture needs a resolvable target location. Set the target location to a supported city (${supported}) in the ICP or search \u2014 coordinates are never guessed.`,
    };
  }

  const homeCountry = countryCodeFromName(input.homeCountry ?? undefined);
  const domestic = (input.marketScope ?? "domestic") === "domestic";
  const eligible = domestic && homeCountry
    ? resolved.filter((entry) => entry.country === homeCountry)
    : resolved;
  if (!eligible.length) {
    return {
      ok: false,
      reason: "market_mismatch",
      message: `${resolved[0].label} is outside the domestic market (${homeCountry}). Switch the market to International or Both to include it.`,
    };
  }

  const categories = overtureCategoriesForHints([
    ...(input.targetIndustries ?? []),
    ...(input.products ?? []),
    ...(input.keywords ?? []),
  ]);
  const maxResults = Math.min(20, Math.max(10, input.limit ?? 5));
  const plans = eligible.map((entry) => {
    const planCore = {
      bbox: entry.bbox,
      country: entry.country,
      locality: entry.locality,
      categories,
      maxResults,
      icpIds: Array.from(new Set(input.icpIds ?? [])).sort(),
    };
    return {
      ...planCore,
      timeoutMs: 120000,
      planKey: `overture-${fnv1aHex(JSON.stringify(planCore))}`,
      matchedLocation: entry.label,
    };
  });
  return { ok: true, plans };
}

/** Single-plan convenience (first resolved location), kept for existing callers. */
export function planOvertureJob(input: OverturePlanInput): OverturePlanResult {
  const result = planOvertureJobs(input);
  if (!result.ok) return result;
  return { ok: true, plan: result.plans[0] };
}
