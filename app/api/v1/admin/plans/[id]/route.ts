export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { planPayload } from "@/lib/plans";

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const existing = await prisma.plan.findUnique({ where: { id: params.id } });
  if (!existing) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Plan not found" } }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  // PATCH can carry only the changed fields (e.g. the Highlight switch).
  // Merge the stored plan underneath so omitted fields keep their values
  // instead of falling back to create-time defaults.
  const parsed = planPayload({
    name: existing.name,
    slug: existing.slug ?? undefined,
    description: existing.description,
    priceMonthly: existing.priceMonthly,
    currency: existing.currency,
    ctaLabel: existing.ctaLabel,
    active: existing.active,
    featured: existing.featured,
    sortOrder: existing.sortOrder,
    features: existing.features,
    limits: existing.limits,
    ...(body as Record<string, unknown>),
  });
  if ("error" in parsed) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: parsed.error } },
      { status: 400 }
    );
  }

  if (parsed.data.slug && parsed.data.slug !== existing.slug) {
    const clash = await prisma.plan.findUnique({ where: { slug: parsed.data.slug } });
    if (clash && clash.id !== existing.id) {
      return NextResponse.json(
        { error: { code: "DUPLICATE_SLUG", message: "A plan with that name already exists" } },
        { status: 409 }
      );
    }
  }

  const { createdAt: _createdAt, ...updateData } = parsed.data as Prisma.PlanUncheckedCreateInput;
  const plan = await prisma.plan.update({
    where: { id: params.id },
    data: updateData as Prisma.PlanUncheckedUpdateInput,
  });

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "plan.update",
    category: "billing",
    targetType: "plan",
    targetId: plan.id,
    metadata: {
      name: plan.name,
      priceMonthly: plan.priceMonthly,
      active: plan.active,
      featured: plan.featured,
    },
  });

  return NextResponse.json({ data: plan });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const plan = await prisma.plan.findUnique({ where: { id: params.id } });
  if (!plan) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Plan not found" } }, { status: 404 });
  }

  const [tenants, subscriptions] = await Promise.all([
    prisma.tenant.count({ where: { planId: plan.id } }),
    prisma.subscription.count({ where: { planId: plan.id } }),
  ]);

  if (tenants > 0 || subscriptions > 0) {
    return NextResponse.json(
      {
        error: {
          code: "PLAN_IN_USE",
          message: `This plan is used by ${tenants} compan${tenants === 1 ? "y" : "ies"} and ${subscriptions} subscription${subscriptions === 1 ? "" : "s"}. Deactivate it instead of deleting.`,
        },
      },
      { status: 409 }
    );
  }

  await prisma.plan.delete({ where: { id: plan.id } });

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "plan.delete",
    category: "billing",
    targetType: "plan",
    targetId: plan.id,
    metadata: { name: plan.name },
  });

  return NextResponse.json({ data: { id: plan.id } });
}
