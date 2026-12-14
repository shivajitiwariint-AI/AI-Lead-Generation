export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { icpInput } from "@/lib/icp";
import { catalogueProducts, createIcp, listIcps } from "@/lib/icp-store";

/** List this workspace's ICP profiles (with product associations). */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company", permission: ["settings:read", "settings:write"] });
  if (denied) return denied;

  const [icps, products] = await Promise.all([
    listIcps(ctx.tenantId),
    catalogueProducts(ctx.tenantId),
  ]);
  return NextResponse.json(
    { data: icps, catalogueProducts: products },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** Create a draft ICP profile. */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, {
    module: "company",
    permission: "settings:write",
    activeSubscription: true,
  });
  if (denied) return denied;

  try {
    const input = icpInput.parse(await req.json());
    const company = await prisma.companyProfile.findUnique({
      where: { tenantId: ctx.tenantId },
      select: { industry: true },
    });
    const icp = await createIcp({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      sellerIndustry: company?.industry ?? null,
      input,
    });
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "icp.created",
      category: "config",
      targetType: "ideal_customer_profile",
      targetId: icp.id,
      metadata: { name: icp.name, targetIndustries: icp.targetIndustries, products: icp.products },
    });
    return NextResponse.json({ data: icp }, { status: 201 });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    if (/Unknown catalogue product/.test(String(err?.message))) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    if (err?.code === "P2002") {
      return NextResponse.json(
        { error: { code: "CONFLICT", message: "An ICP with this name already exists." } },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Failed") } },
      { status: 500 }
    );
  }
}
