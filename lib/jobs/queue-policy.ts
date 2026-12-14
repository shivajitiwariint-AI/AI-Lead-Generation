/**
 * Queue policy pure helpers (Master Phase 7). Kept side-effect free so the
 * retry/lease/dead-letter rules are unit-testable without a database.
 */

export const DEFAULT_LEASE_MS = 120_000;
export const DEFAULT_JOB_TIMEOUT_MS = 600_000;
export const DEFAULT_PER_TENANT_LIMIT = 5;

export function getLeaseMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.JOB_LEASE_MS ?? "", 10);
  return Number.isFinite(n) && n >= 15_000 ? n : DEFAULT_LEASE_MS;
}

export function getJobTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.JOB_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(n) && n >= 5_000 ? n : DEFAULT_JOB_TIMEOUT_MS;
}

/** Exponential backoff in ms, capped at 60 minutes (matches prior behaviour). */
export function backoffMs(attempts: number): number {
  const a = Math.max(1, Math.floor(attempts) || 1);
  const minutes = Math.min(60, Math.pow(2, a) * 2);
  return minutes * 60 * 1000;
}

/** After a failed attempt: retry (pending) or dead-letter when exhausted. */
export function nextStatusAfterFailure(
  attempts: number,
  maxAttempts: number
): "pending" | "dead_letter" {
  const max = Math.max(1, Math.floor(maxAttempts) || 1);
  return attempts >= max ? "dead_letter" : "pending";
}

/**
 * A running job is stale when its lease has expired. Legacy running rows
 * (claimed before leases existed) have a null lease and count as stale.
 */
export function isLeaseExpired(
  leaseExpiresAt: Date | string | null | undefined,
  now: Date
): boolean {
  if (!leaseExpiresAt) return true;
  const t = leaseExpiresAt instanceof Date ? leaseExpiresAt.getTime() : Date.parse(leaseExpiresAt);
  return Number.isFinite(t) && t < now.getTime();
}

/** Whether a manual replay is allowed from the job's current status. */
export function canReplay(status: string): boolean {
  return status === "failed" || status === "dead_letter";
}
