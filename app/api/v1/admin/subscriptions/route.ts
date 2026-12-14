export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import {
  assignPlanToTenant,
  normalizeCycle,
  renewSubscription,
  SETTABLE_SUBSCRIPTION_STATUSES,
  type SettableSubscriptionStatus,
} from "@/lib/billing";

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const tenants = await prisma.tenant.findMany({
    where: { slug: { not: "platform" } },
    select: { id: true, name: true, slug: true, planId: true, status: true },
    orderBy: { name: "asc" },
  });

  const [plans, subscriptions] = await Promise.all([
    prisma.plan.findMany({
      select: { id: true, name: true, slug: true, priceMonthly: true, priceAnnual: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.subscription.findMany({ orderBy: { createdAt: "desc" } }),
  ]);

  const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));
  const latestSubscription = new Map<string, (typeof subscriptions)[number]>();
  for (const subscription of subscriptions) {
    if (!latestSubscription.has(subscription.tenantId)) {
      latestSubscription.set(subscription.tenantId, subscription);
    }
  }

  return NextResponse.json({
    data: tenants.map((tenant) => {
      const subscription = latestSubscription.get(tenant.id) ?? null;
      return {
        ...tenant,
        planName: tenant.planId ? planNames.get(tenant.planId) ?? null : null,
        subscription: subscription
          ? {
              id: subscription.id,
              planId: subscription.planId,
              status: subscription.status,
              billingCycle: subscription.billingCycle,
              cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
              currentPeriodStart: subscription.currentPeriodStart,
              currentPeriodEnd: subscription.currentPeriodEnd,
            }
          : null,
      };
    }),
    plans,
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const input = body as Record<string, unknown>;
  const tenantId = typeof input.tenantId === "string" ? input.tenantId : "";
  const action = typeof input.action === "string" ? input.action : "assign";

  if (!tenantId) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Company is required" } },
      { status: 400 }
    );
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Company not found" } }, { status: 404 });
  }

  if (action === "renew") {
    const subscription = await renewSubscription(tenantId);
    if (!subscription) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "No subscription to renew" } },
        { status: 404 }
      );
    }
    await recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "subscription.renewed",
      category: "billing",
      targetType: "subscription",
      targetId: subscription.id,
      metadata: { billingCycle: subscription.billingCycle, currentPeriodEnd: subscription.currentPeriodEnd },
    });
    return NextResponse.json({ data: subscription });
  }

  if (action === "setStatus") {
    const status = input.status as SettableSubscriptionStatus;
    if (!SETTABLE_SUBSCRIPTION_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid subscription status" } },
        { status: 400 }
      );
    }
    const existing = await prisma.subscription.findFirst({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "No subscription for this company" } },
        { status: 404 }
      );
    }
    const subscription = await prisma.subscription.update({
      where: { id: existing.id },
      data: { status },
    });
    await recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "subscription.status_changed",
      category: "billing",
      targetType: "subscription",
      targetId: subscription.id,
      metadata: { from: existing.status, to: status },
    });
    return NextResponse.json({ data: subscription });
  }

  // Default action: assign/upgrade/downgrade plan (Super Admin assignment).
  const planId = typeof input.planId === "string" ? input.planId : "";
  if (!planId) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Plan is required for assignment" } },
      { status: 400 }
    );
  }
  const plan = await prisma.plan.findUnique({ where: { id: planId }, select: { id: true, name: true } });
  if (!plan) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Plan not found" } }, { status: 404 });
  }

  const subscription = await assignPlanToTenant(tenantId, planId, "ACTIVE", {
    cycle: normalizeCycle(input.cycle),
  });

  await recordAudit({
    tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "subscription.assign",
    category: "billing",
    targetType: "subscription",
    targetId: subscription.id,
    metadata: { planId, planName: plan.name, cycle: subscription.billingCycle },
  });

  return NextResponse.json({ data: subscription });
}
