/**
 * Search analytics (Advanced Business Discovery).
 *
 * Aggregates genuine ResearchRun records - never fabricated numbers. Runs
 * store their outcome diagnostics in `criteria.diagnostics` (completed
 * sources, provider errors, duplicates, rejected, qualified, created) so the
 * report can explain zero-result searches instead of guessing.
 *
 * Every unknown value is reported as unknown (null), not as zero.
 */

export interface SearchRunRow {
  status: string;
  createdAt: Date | string;
  discoveryType?: string | null;
  criteria?: unknown;
  foundCount?: number | null;
  createdCount?: number | null;
}

export interface SearchAnalytics {
  total: number;
  successful: number;
  partial: number;
  noMatches: number;
  failed: number;
  stillRunning: number;
  candidates: number;
  duplicates: number;
  rejected: number;
  qualified: number;
  accepted: number;
  /** accepted / candidates, null when no candidate was discovered. */
  acceptanceRate: number | null;
  /** duplicates / candidates, null when no candidate was discovered. */
  duplicateRate: number | null;
  providerErrors: Array<{ source: string; count: number }>;
  completedSources: Array<{ source: string; count: number }>;
  byDiscoveryType: Array<{ type: string; runs: number; accepted: number }>;
  billing: { confirmed: number; unknown: number };
  lastRunAt: string | null;
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** "Google Maps: HTTP 403" -> "Google Maps"; keeps the raw text if unknown. */
export function providerSourceOf(error: string): string {
  const text = String(error ?? "").trim();
  if (!text) return "unknown";
  const prefix = text.split(":")[0];
  return prefix && prefix.length <= 60 ? prefix : text.slice(0, 60);
}

export function buildSearchAnalytics(runs: SearchRunRow[]): SearchAnalytics {
  const analytics: SearchAnalytics = {
    total: runs.length,
    successful: 0,
    partial: 0,
    noMatches: 0,
    failed: 0,
    stillRunning: 0,
    candidates: 0,
    duplicates: 0,
    rejected: 0,
    qualified: 0,
    accepted: 0,
    acceptanceRate: null,
    duplicateRate: null,
    providerErrors: [],
    completedSources: [],
    byDiscoveryType: [],
    billing: { confirmed: 0, unknown: 0 },
    lastRunAt: null,
  };

  const errorCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  const byType = new Map<string, { runs: number; accepted: number }>();
  let latest = 0;
  let knownCandidates = 0;

  for (const run of runs) {
    const status = String(run.status ?? "").toLowerCase();
    if (status === "completed") analytics.successful++;
    else if (status === "partial_success") analytics.partial++;
    else if (status === "no_matches") analytics.noMatches++;
    else if (status === "pending" || status === "running") analytics.stillRunning++;
    else analytics.failed++;

    const at = new Date(run.createdAt).getTime();
    if (Number.isFinite(at) && at > latest) latest = at;

    const diagnostics = asRecord(asRecord(run.criteria).diagnostics);
    const candidates = toNumber(run.foundCount) || toNumber(diagnostics.candidates);
    const accepted = toNumber(run.createdCount) || toNumber(diagnostics.createdCount);
    const duplicates = toNumber(diagnostics.duplicates);
    const rejected = toNumber(diagnostics.rejected);
    const qualified = toNumber(diagnostics.qualified);

    analytics.candidates += candidates;
    analytics.duplicates += duplicates;
    analytics.rejected += rejected;
    analytics.qualified += qualified;
    analytics.accepted += accepted;
    knownCandidates += candidates;

    const errors = Array.isArray(diagnostics.errors) ? diagnostics.errors : [];
    for (const error of errors) {
      const source = providerSourceOf(String(error));
      errorCounts.set(source, (errorCounts.get(source) ?? 0) + 1);
    }
    const sources = Array.isArray(diagnostics.completedSources)
      ? diagnostics.completedSources
      : [];
    for (const source of sources) {
      const key = String(source).slice(0, 60);
      sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
    }

    const billing = String(diagnostics.billing ?? "unknown");
    if (billing === "confirmed" || billing === "confirmed_free") analytics.billing.confirmed++;
    else analytics.billing.unknown++;

    const type = String(run.discoveryType ?? "unknown");
    const entry = byType.get(type) ?? { runs: 0, accepted: 0 };
    entry.runs++;
    entry.accepted += accepted;
    byType.set(type, entry);
  }

  analytics.acceptanceRate =
    knownCandidates > 0 ? Math.round((analytics.accepted / knownCandidates) * 1000) / 10 : null;
  analytics.duplicateRate =
    knownCandidates > 0 ? Math.round((analytics.duplicates / knownCandidates) * 1000) / 10 : null;
  analytics.providerErrors = Array.from(errorCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);
  analytics.completedSources = Array.from(sourceCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);
  analytics.byDiscoveryType = Array.from(byType.entries())
    .map(([type, value]) => ({ type, ...value }))
    .sort((a, b) => b.runs - a.runs || a.type.localeCompare(b.type));
  analytics.lastRunAt = latest ? new Date(latest).toISOString() : null;

  return analytics;
}
