/**
 * Discovery types (Master Phase 5).
 *
 * Every lead records HOW it was discovered. Research runs can only use
 * permitted, configured live sources; types without a permitted configured
 * source fail closed with an honest explanation instead of falling back to
 * invented data.
 */

export const DISCOVERY_TYPES = [
  "potential_businesses",
  "project_requirements",
  "outsourcing_partnerships",
  "govt_procurement",
  "inbound_enquiries",
  "manual_imported",
  "unknown",
] as const;
export type DiscoveryType = (typeof DISCOVERY_TYPES)[number];

export const DISCOVERY_TYPE_LABELS: Record<DiscoveryType, string> = {
  potential_businesses: "Potential businesses",
  project_requirements: "Active project requirements",
  outsourcing_partnerships: "Outsourcing partnerships",
  govt_procurement: "Government procurement",
  inbound_enquiries: "Inbound enquiries",
  manual_imported: "Manual/imported",
  unknown: "Unknown",
};

/** Types a research run may execute against live sources. */
export const RESEARCHABLE_DISCOVERY_TYPES: DiscoveryType[] = [
  "potential_businesses",
  "project_requirements",
  "outsourcing_partnerships",
];

/** Strict parse for API input. Returns null for anything unrecognized. */
export function parseDiscoveryType(value: unknown): DiscoveryType | null {
  if (typeof value !== "string") return null;
  return (DISCOVERY_TYPES as readonly string[]).includes(value)
    ? (value as DiscoveryType)
    : null;
}

/** Lenient parse for stored/criteria values: falls back to potential_businesses. */
export function normalizeDiscoveryType(
  value: unknown,
  fallback: DiscoveryType = "potential_businesses"
): DiscoveryType {
  return parseDiscoveryType(value) ?? fallback;
}

/**
 * Why a research run cannot execute for this type, or null when it can.
 * Fail-closed: no permitted source is configured for these types today.
 */
export function researchTypeBlocker(type: DiscoveryType): string | null {
  switch (type) {
    case "govt_procurement":
      return "Government procurement discovery requires an official tender source connection, which is not configured. Use Evidence search for reviewed tender or RFP documents.";
    case "inbound_enquiries":
      return "Inbound enquiries arrive through website forms, chatbots, and webhooks — use those channels instead of a research run.";
    case "manual_imported":
      return "Manual/imported leads are added via Leads (New or CSV import), not research runs.";
    default:
      return null;
  }
}

/** Intent-signal platforms whose posts can express an active requirement. */
export const INTENT_SOURCE_PLATFORMS = ["X", "YouTube", "Reddit"];

/**
 * Effective type stamped on a created lead. Under "project requirements",
 * only intent-signal posts are requirements; directory businesses found by
 * the same search remain potential businesses (honest labelling).
 */
export function effectiveDiscoveryType(
  requested: DiscoveryType,
  sourcePlatform: string | null | undefined,
  synthetic: boolean
): DiscoveryType {
  if (synthetic) {
    return RESEARCHABLE_DISCOVERY_TYPES.includes(requested) ? requested : "potential_businesses";
  }
  if (requested === "project_requirements") {
    return sourcePlatform && INTENT_SOURCE_PLATFORMS.includes(sourcePlatform)
      ? "project_requirements"
      : "potential_businesses";
  }
  if (requested === "outsourcing_partnerships" || requested === "potential_businesses") {
    return requested;
  }
  return "potential_businesses";
}

function cleanText(value: unknown, max = 1000): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed || null;
}

/**
 * Split a candidate into observed facts vs inferred signals.
 * - Live candidates: the source's own text (listing/post) is observed;
 *   website-analysis findings are inferred.
 * - Synthetic candidates: everything is inferred (fictional), never observed.
 */
export function deriveObservedInferred(candidate: {
  reason?: string | null;
  websiteAnalysis?: string | null;
  websiteSignals?: string[] | null;
}, usedLive: boolean, synthetic: boolean): { observed: string | null; inferred: string | null } {
  const reason = cleanText(candidate.reason, 500);
  const signals = Array.isArray(candidate.websiteSignals)
    ? candidate.websiteSignals.map((s) => cleanText(s, 200)).filter(Boolean) as string[]
    : [];
  const inferredParts = [
    cleanText(candidate.websiteAnalysis, 500),
    signals.length ? `Detected signals: ${signals.join(", ")}` : null,
  ].filter(Boolean) as string[];

  if (!usedLive || synthetic) {
    const inferred = [reason, ...inferredParts].filter(Boolean).join(" | ") || null;
    return { observed: null, inferred };
  }
  return {
    observed: reason,
    inferred: inferredParts.length ? inferredParts.join(" | ") : null,
  };
}

/** Parse a date only when the source explicitly provided a valid one. */
export function parseExplicitDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Budget/deadline are copied only when a live source payload explicitly
 * carries them. Synthetic values are never persisted as facts.
 */
export function explicitBudget(candidate: { budget?: unknown }, usedLive: boolean, synthetic: boolean): string | null {
  if (!usedLive || synthetic) return null;
  return cleanText(candidate.budget, 100);
}

export function explicitDeadline(candidate: { deadline?: unknown }, usedLive: boolean, synthetic: boolean): Date | null {
  if (!usedLive || synthetic) return null;
  return parseExplicitDate(candidate.deadline);
}

export function confidenceScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const clamped = Math.min(1, Math.max(0, value));
  return Math.round(clamped * 100);
}
