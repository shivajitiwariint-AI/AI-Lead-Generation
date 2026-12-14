export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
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

function badRequest(message: string) {
  return NextResponse.json(
    { error: { code: "VALIDATION_ERROR", message } },
    { status: 400 }
  );
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const plans = await prisma.plan.findMany({
    orderBy: [{ sortOrder: "asc" }, { priceMonthly: "asc" }],
  });

  return NextResponse.json({ data: plans });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.isSuperAdmin) return forbidden();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return badRequest("Invalid JSON body");

  const parsed = planPayload(body as Record<string, unknown>);
  if ("error" in parsed) return badRequest(parsed.error);

  const existing = parsed.data.slug
    ? await prisma.plan.findUnique({ where: { slug: parsed.data.slug } })
    : null;
  if (existing) {
    return NextResponse.json(
      { error: { code: "DUPLICATE_SLUG", message: "A plan with that name already exists" } },
      { status: 409 }
    );
  }

  const plan = await prisma.plan.create({ data: parsed.data });

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "plan.create",
    category: "billing",
    targetType: "plan",
    targetId: plan.id,
    metadata: { name: plan.name, priceMonthly: plan.priceMonthly },
  });

  return NextResponse.json({ data: plan }, { status: 201 });
}
