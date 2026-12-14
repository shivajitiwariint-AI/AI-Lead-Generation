/**
 * AI quota semantics (Advanced Discovery · usage enforcement).
 *
 * Quotas come from the subscription plan (`aiRequestsMonthly`,
 * `aiTokensMonthly`) and optional per-tenant `AIBudget` rows. Pure and
 * unit-tested so zero, null and unlimited values behave predictably.
 *
 * Conventions (documented, tested):
 *  - null / undefined / non-finite / negative => unlimited;
 *  - 0 => zero allowance: any request is exhausted;
 *  - a request is exhausted when `used >= limit` (the limit is a maximum).
 */

export function normalizeQuota(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < 0) return null; // negative means unlimited (plan convention)
  return Math.floor(n);
}

export function quotaExhausted(limit: number | null, used: number): boolean {
  if (limit === null) return false;
  return used >= limit;
}

/** The stricter of two limits; null means "no limit" for that side. */
export function strictestLimit(
  ...limits: Array<number | null | undefined>
): number | null {
  const values = limits
    .map((value) => normalizeQuota(value))
    .filter((value): value is number => value !== null);
  return values.length ? Math.min(...values) : null;
}

export interface AiQuotaSnapshot {
  requestLimit: number | null;
  tokenLimit: number | null;
  usedRequests: number;
  usedTokens: number;
}

export interface AiQuotaEvaluation {
  exhausted: boolean;
  requestExhausted: boolean;
  tokenExhausted: boolean;
  reason: "requests" | "tokens" | null;
}

export function evaluateAiQuota(snapshot: AiQuotaSnapshot): AiQuotaEvaluation {
  const requestExhausted =
    snapshot.requestLimit !== null && quotaExhausted(snapshot.requestLimit, snapshot.usedRequests);
  const tokenExhausted =
    snapshot.tokenLimit !== null && quotaExhausted(snapshot.tokenLimit, snapshot.usedTokens);
  return {
    exhausted: requestExhausted || tokenExhausted,
    requestExhausted,
    tokenExhausted,
    reason: requestExhausted ? "requests" : tokenExhausted ? "tokens" : null,
  };
}

/** Human-readable explanation used in API errors. */
export function quotaMessage(reason: "requests" | "tokens" | null): string {
  if (reason === "requests") {
    return "Monthly AI request quota is used up for this workspace. Upgrade your plan or wait for the next period.";
  }
  if (reason === "tokens") {
    return "Monthly AI token quota is used up for this workspace. Upgrade your plan or wait for the next period.";
  }
  return "AI usage limit reached for this workspace.";
}
