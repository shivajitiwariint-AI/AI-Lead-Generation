export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { Prisma, PaymentStatus } from "@prisma/client";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { assignPlanToTenant as assignPlanShared, subscriptionStatusForPayment } from "@/lib/billing";

const PAYMENT_STATUSES: PaymentStatus[] = ["PENDING", "PAID", "FAILED", "REFUNDED"];

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

function badRequest(message: string) {
  return NextResponse.json(
    { error: { code: "VALIDATION_ERROR", message } },
    { status: 400 }
  );
}

async function assignPlanToTenant(tenantId: string, planId: string, status: PaymentStatus) {
  return assignPlanShared(tenantId, planId, subscriptionStatusForPayment(status));
}

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const tenantId = url.searchParams.get("tenantId");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 200) || 200, 500);

  const where: Prisma.PaymentWhereInput = {};
  if (status && PAYMENT_STATUSES.includes(status as PaymentStatus)) {
    where.status = status as PaymentStatus;
  }
  if (tenantId) where.tenantId = tenantId;

  const [payments, tenants, plans, collected, pending, refunded, monthCollected] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: "desc" }, take: limit }),
    prisma.tenant.findMany({
      where: { slug: { not: "platform" } },
      select: { id: true, name: true, planId: true },
      orderBy: { name: "asc" },
    }),
    prisma.plan.findMany({ select: { id: true, name: true, priceMonthly: true }, orderBy: { sortOrder: "asc" } }),
    prisma.payment.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { status: "PENDING" }, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { status: "REFUNDED" }, _sum: { amount: true } }),
    prisma.payment.aggregate({
      where: {
        status: "PAID",
        paidAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
      },
      _sum: { amount: true },
    }),
  ]);

  const tenantNames = new Map(tenants.map((t) => [t.id, t.name]));
  const planNames = new Map(plans.map((p) => [p.id, p.name]));

  return NextResponse.json({
    data: payments.map((payment) => ({
      ...payment,
      tenantName: payment.tenantId ? tenantNames.get(payment.tenantId) ?? null : null,
      planName: payment.planId ? planNames.get(payment.planId) ?? null : null,
    })),
    summary: {
      collected: collected._sum.amount ?? 0,
      pending: pending._sum.amount ?? 0,
      refunded: refunded._sum.amount ?? 0,
      monthCollected: monthCollected._sum.amount ?? 0,
    },
    tenants,
    plans,
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return badRequest("Invalid JSON body");

  const input = body as Record<string, unknown>;
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount < 0) return badRequest("Amount must be a positive number");

  const status = (typeof input.status === "string" ? input.status : "PAID") as PaymentStatus;
  if (!PAYMENT_STATUSES.includes(status)) return badRequest("Invalid payment status");

  const tenantId = typeof input.tenantId === "string" && input.tenantId ? input.tenantId : null;
  const planId = typeof input.planId === "string" && input.planId ? input.planId : null;

  if (tenantId) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) return badRequest("Company not found");
  }
  if (planId) {
    const plan = await prisma.plan.findUnique({ where: { id: planId }, select: { id: true } });
    if (!plan) return badRequest("Plan not found");
  }

  let subscriptionId: string | null = null;
  if (input.assignPlan === true && tenantId && planId) {
    const subscription = await assignPlanToTenant(tenantId, planId, status);
    subscriptionId = subscription.id;
  }

  const payment = await prisma.payment.create({
    data: {
      tenantId,
      planId,
      subscriptionId,
      amount: Math.round(amount),
      currency:
        typeof input.currency === "string" && input.currency.trim()
          ? input.currency.trim().toUpperCase().slice(0, 10)
          : "INR",
      status,
      method: typeof input.method === "string" && input.method ? input.method.slice(0, 50) : null,
      reference:
        typeof input.reference === "string" && input.reference ? input.reference.slice(0, 200) : null,
      notes: typeof input.notes === "string" && input.notes ? input.notes : null,
      periodStart:
        typeof input.periodStart === "string" && input.periodStart
          ? new Date(input.periodStart)
          : null,
      periodEnd:
        typeof input.periodEnd === "string" && input.periodEnd ? new Date(input.periodEnd) : null,
      paidAt: status === "PAID" ? new Date() : null,
      createdById: ctx.userId,
    },
  });

  await recordAudit({
    tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "payment.create",
    category: "billing",
    targetType: "payment",
    targetId: payment.id,
    metadata: { amount: payment.amount, status: payment.status, planId, tenantId },
  });

  return NextResponse.json({ data: payment }, { status: 201 });
}
