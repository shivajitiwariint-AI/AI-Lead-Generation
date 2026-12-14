/**
 * Subscription lifecycle policy (S3) — pure helpers, unit-tested.
 *
 * Rules:
 * - Free-plan and internal subscriptions never expire by time (but an
 *   explicit SUSPENDED/PAUSED status still blocks writes).
 * - Paid TRIALING/ACTIVE/PAST_DUE subscriptions block writes once the
 *   period end has passed.
 * - CANCELED blocks immediately unless cancel-at-period-end is set and
 *   the period has not ended.
 * - Missing subscription (legacy tenants) never blocks — backfill assigns
 *   Free explicitly (scripts/setup-subscriptions.js).
 */

export interface SubscriptionLike {
  status?: string | null;
  currentPeriodEnd?: Date | string | null;
  cancelAtPeriodEnd?: boolean | null;
  entitlementsOverride?: unknown;
}

export interface PlanLike {
  slug?: string | null;
  priceMonthly?: number | null;
}

export function isFreePlan(plan: PlanLike | null | undefined): boolean {
  if (!plan) return false;
  return plan.slug === "free" || plan.priceMonthly === 0;
}

export function isInternalExempt(sub: SubscriptionLike | null | undefined): boolean {
  const o = sub?.entitlementsOverride;
  return Boolean(o && typeof o === "object" && (o as any).internal === true);
}

/** Far-future period end for perpetual (free/internal) subscriptions. */
export function perpetualPeriodEnd(start: Date = new Date()): Date {
  const d = new Date(start);
  d.setFullYear(d.getFullYear() + 100);
  return d;
}

/** Period end for a new/renewed subscription on the given cycle. */
export function periodEndForCycle(
  plan: PlanLike,
  sub: SubscriptionLike | null | undefined,
  start: Date = new Date(),
  cycle: string = "monthly"
): Date {
  if (isFreePlan(plan) || isInternalExempt(sub)) return perpetualPeriodEnd(start);
  const d = new Date(start);
  if (cycle === "annual") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

function toTime(v: Date | string | null | undefined): number {
  if (!v) return Number.NaN;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isFinite(t) ? t : Number.NaN;
}

/** True when writes/AI must be blocked for this subscription state. */
export function subscriptionWriteBlocked(
  sub: SubscriptionLike | null | undefined,
  plan: PlanLike | null | undefined,
  now: Date = new Date()
): boolean {
  if (!sub) return false;
  const status = String(sub.status ?? "").toUpperCase();
  if (status === "SUSPENDED" || status === "PAUSED") return true;
  if (isFreePlan(plan) || isInternalExempt(sub)) return false;

  const end = toTime(sub.currentPeriodEnd);
  const periodEnded = Number.isFinite(end) && end <= now.getTime();

  if (status === "EXPIRED") return true;
  if (status === "CANCELED") {
    return !(sub.cancelAtPeriodEnd === true && !periodEnded);
  }
  if (status === "TRIALING" || status === "ACTIVE" || status === "PAST_DUE") {
    return periodEnded;
  }
  return false;
}
