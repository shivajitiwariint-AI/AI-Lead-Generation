import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTenantPlanLimits, type PlanLimits } from "@/lib/plan-limits";
import { startOfUtcDay } from "@/lib/email-policy";

/**
 * Company subscription usage summary (S5): current plan + subscription,
 * effective limits (plan + overrides), and current usage counters.
 * Used by the Company Owner subscription dashboard.
 */
export interface TenantUsageSummary {
  plan: {
    id: string | null;
    name: string | null;
    slug: string | null;
    priceMonthly: number | null;
    priceAnnual: number | null;
    currency: string;
    features: string[];
    supportLevel: string | null;
  } | null;
  subscription: {
    id: string;
    status: string;
    billingCycle: string;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
    internal: boolean;
  } | null;
  limits: PlanLimits;
  usage: {
    leads: number;
    users: number;
    campaigns: number;
    documents: number;
    emailsSentToday: number;
    aiTokensThisMonth: number;
    aiRequestsThisMonth: number;
  };
}

export async function getTenantUsageSummary(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<TenantUsageSummary> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const dayStart = startOfUtcDay(now);

  const [tenant, subscription, limits, leads, users, campaigns, documents, emailsToday, aiLogs] =
    await Promise.all([
      client.tenant.findUnique({
        where: { id: tenantId },
        select: { planId: true },
      }),
      client.subscription.findFirst({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
      }),
      getTenantPlanLimits(tenantId, client),
      client.lead.count({ where: { tenantId } }),
      client.tenantUser.count({ where: { tenantId, status: "ACTIVE" } }),
      client.campaign.count({ where: { tenantId } }),
      client.knowledgeDocument.count({ where: { tenantId } }),
      client.message.count({
        where: {
          tenantId,
          channel: "email",
          sentAt: { gte: dayStart },
          status: { in: ["provider_accepted", "delivered", "sent"] },
        },
      }),
      client.aIUsageLog.findMany({
        where: { tenantId, createdAt: { gte: monthStart } },
        select: { inputTokens: true, outputTokens: true },
      }),
    ]);

  const planId = subscription?.planId ?? tenant?.planId ?? null;
  const plan = planId
    ? await client.plan.findUnique({
        where: { id: planId },
        select: {
          id: true,
          name: true,
          slug: true,
          priceMonthly: true,
          priceAnnual: true,
          currency: true,
          features: true,
          supportLevel: true,
        },
      })
    : null;

  const override = subscription?.entitlementsOverride as any;
  const aiTokensThisMonth = aiLogs.reduce(
    (sum, l) => sum + (l.inputTokens ?? 0) + (l.outputTokens ?? 0),
    0
  );

  return {
    plan: plan
      ? {
          ...plan,
          features: Array.isArray(plan.features)
            ? plan.features.filter((f): f is string => typeof f === "string")
            : [],
        }
      : null,
    subscription: subscription
      ? {
          id: subscription.id,
          status: subscription.status,
          billingCycle: subscription.billingCycle,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          internal: Boolean(override && typeof override === "object" && override.internal === true),
        }
      : null,
    limits,
    usage: {
      leads,
      users,
      campaigns,
      documents,
      emailsSentToday: emailsToday,
      aiTokensThisMonth,
      aiRequestsThisMonth: aiLogs.length,
    },
  };
}
