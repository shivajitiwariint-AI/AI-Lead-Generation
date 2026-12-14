export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { getTenantUsageSummary } from "@/lib/subscription-usage";
import { subscriptionWriteBlocked } from "@/lib/subscription-policy";

/**
 * Company Owner subscription dashboard data (S5): current plan,
 * subscription lifecycle state, effective limits, usage counters,
 * available plans for upgrade, and tenant billing history.
 * Reads remain available even when the subscription blocks writes.
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, {
    module: "company",
    permission: ["settings:write", "reports:read"],
  });
  if (denied) return denied;

  const summary = await getTenantUsageSummary(ctx.tenantId);

  const [plans, payments] = await Promise.all([
    prisma.plan.findMany({
      where: { active: true },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        priceMonthly: true,
        priceAnnual: true,
        currency: true,
        supportLevel: true,
        features: true,
        limits: true,
      },
    }),
    prisma.payment.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        amount: true,
        currency: true,
        status: true,
        method: true,
        reference: true,
        periodStart: true,
        periodEnd: true,
        paidAt: true,
        createdAt: true,
      },
    }),
  ]);

  const writeBlocked = summary.subscription
    ? subscriptionWriteBlocked(summary.subscription as any, {
        slug: summary.plan?.slug ?? ctx.planSlug,
        priceMonthly: summary.plan?.priceMonthly ?? ctx.planPriceMonthly,
      })
    : false;

  return NextResponse.json({
    ...summary,
    writeBlocked,
    availablePlans: plans,
    billingHistory: payments,
  });
}
