export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { Prisma, PaymentStatus } from "@prisma/client";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";

const PAYMENT_STATUSES: PaymentStatus[] = ["PENDING", "PAID", "FAILED", "REFUNDED"];

function forbidden() {
  return NextResponse.json(
    { error: { code: "FORBIDDEN", message: "Super admin only" } },
    { status: 403 }
  );
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const payment = await prisma.payment.findUnique({ where: { id: params.id } });
  if (!payment) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Payment not found" } }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const input = body as Record<string, unknown>;
  const data: Prisma.PaymentUpdateInput = {};

  if (input.status !== undefined) {
    const status = String(input.status) as PaymentStatus;
    if (!PAYMENT_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid payment status" } },
        { status: 400 }
      );
    }
    data.status = status;
    if (status === "PAID" && !payment.paidAt) data.paidAt = new Date();
  }

  if (input.amount !== undefined) {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Amount must be a positive number" } },
        { status: 400 }
      );
    }
    data.amount = Math.round(amount);
  }

  if (input.method !== undefined) {
    data.method = typeof input.method === "string" && input.method ? input.method.slice(0, 50) : null;
  }
  if (input.reference !== undefined) {
    data.reference =
      typeof input.reference === "string" && input.reference ? input.reference.slice(0, 200) : null;
  }
  if (input.notes !== undefined) {
    data.notes = typeof input.notes === "string" && input.notes ? input.notes : null;
  }

  const updated = await prisma.payment.update({ where: { id: params.id }, data });

  await recordAudit({
    tenantId: updated.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "payment.update",
    category: "billing",
    targetType: "payment",
    targetId: updated.id,
    metadata: { status: updated.status, amount: updated.amount },
  });

  return NextResponse.json({ data: updated });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const payment = await prisma.payment.findUnique({ where: { id: params.id } });
  if (!payment) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Payment not found" } }, { status: 404 });
  }

  await prisma.payment.delete({ where: { id: payment.id } });

  await recordAudit({
    tenantId: payment.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "payment.delete",
    category: "billing",
    targetType: "payment",
    targetId: payment.id,
    metadata: { amount: payment.amount },
  });

  return NextResponse.json({ data: { id: payment.id } });
}
