import type { PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { periodEndForCycle } from "@/lib/subscription-policy";

/**
 * Shared subscription assignment/renewal logic (S5/S6).
 * Used by Super Admin subscriptions API, manual payments API, and the
 * verified payment webhook. All plan activations flow through here so
 * period/status semantics stay consistent.
 */

export type BillingCycle = "monthly" | "annual" | "none";

export function normalizeCycle(value: unknown, fallback: BillingCycle = "monthly"): BillingCycle {
  return value === "annual" || value === "none" ? value : value === "monthly" ? "monthly" : fallback;
}

async function loadPlan(planId: string, client: Prisma.TransactionClient | typeof prisma) {
  return client.plan.findUnique({
    where: { id: planId },
    select: { id: true, slug: true, priceMonthly: true },
  });
}

/**
 * Assign (or reassign) a plan to a tenant: updates Tenant.planId and the
 * tenant's current subscription row (creates one when absent). Status is
 * derived from the payment outcome by the caller.
 */
export async function assignPlanToTenant(
  tenantId: string,
  planId: string,
  status: "ACTIVE" | "TRIALING" | "PAST_DUE",
  opts: { cycle?: BillingCycle; client?: Prisma.TransactionClient | typeof prisma } = {}
) {
  const client = opts.client ?? prisma;
  const now = new Date();
  const plan = await loadPlan(planId, client);
  const cycle = opts.cycle ?? "monthly";
  const periodEnd = plan ? periodEndForCycle(plan, null, now, cycle) : periodEndForCycle({ slug: null, priceMonthly: null }, null, now, cycle);

  await client.tenant.update({ where: { id: tenantId }, data: { planId } });

  const existing = await client.subscription.findFirst({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return client.subscription.update({
      where: { id: existing.id },
      data: {
        planId,
        status,
        billingCycle: cycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });
  }
  return client.subscription.create({
    data: {
      tenantId,
      planId,
      status,
      billingCycle: cycle,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    },
  });
}

/** Map a manual/gateway payment outcome to a subscription status. */
export function subscriptionStatusForPayment(status: PaymentStatus): "ACTIVE" | "TRIALING" | "PAST_DUE" {
  return status === "PAID" ? "ACTIVE" : status === "PENDING" ? "TRIALING" : "PAST_DUE";
}

/** Renew the tenant's current subscription by one billing cycle. */
export async function renewSubscription(tenantId: string) {
  const existing = await prisma.subscription.findFirst({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  if (!existing) return null;
  const plan = await loadPlan(existing.planId, prisma);
  const now = new Date();
  const base = existing.currentPeriodEnd && existing.currentPeriodEnd > now ? existing.currentPeriodEnd : now;
  const periodEnd = periodEndForCycle(plan ?? { slug: null, priceMonthly: null }, existing, base, existing.billingCycle || "monthly");
  return prisma.subscription.update({
    where: { id: existing.id },
    data: {
      status: existing.status === "SUSPENDED" ? existing.status : "ACTIVE",
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
    },
  });
}

export const SETTABLE_SUBSCRIPTION_STATUSES = [
  "ACTIVE",
  "TRIALING",
  "PAST_DUE",
  "PAUSED",
  "SUSPENDED",
  "CANCELED",
] as const;
export type SettableSubscriptionStatus = (typeof SETTABLE_SUBSCRIPTION_STATUSES)[number];
