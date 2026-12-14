export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { icpInput } from "@/lib/icp";
import { archiveIcp, getIcp, updateIcp } from "@/lib/icp-store";

function contextError(ctx: Awaited<ReturnType<typeof getAuthContext>>) {
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  return null;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  const unauthenticated = contextError(ctx);
  if (unauthenticated) return unauthenticated;
  const denied = authorizeTenant(ctx, { module: "company", permission: ["settings:read", "settings:write"] });
  if (denied) return denied;

  const icp = await getIcp(ctx.tenantId!, params.id);
  if (!icp) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "ICP not found" } }, { status: 404 });
  }
  return NextResponse.json({ data: icp });
}

/** Edit a profile. Any definition change bumps the version and re-enters review. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  const unauthenticated = contextError(ctx);
  if (unauthenticated) return unauthenticated;
  const denied = authorizeTenant(ctx, {
    module: "company",
    permission: "settings:write",
    activeSubscription: true,
  });
  if (denied) return denied;

  try {
    const input = icpInput.parse(await req.json());
    const company = await prisma.companyProfile.findUnique({
      where: { tenantId: ctx.tenantId! },
      select: { industry: true },
    });
    const icp = await updateIcp({
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      id: params.id,
      sellerIndustry: company?.industry ?? null,
      input,
      canApprove: ctx.isSuperAdmin || ctx.role === "COMPANY_OWNER",
    });
    if (!icp) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "ICP not found" } }, { status: 404 });
    }
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: icp.status === "approved" ? "icp.approved" : "icp.updated",
      category: "config",
      targetType: "ideal_customer_profile",
      targetId: icp.id,
      metadata: { name: icp.name, version: icp.version, status: icp.status },
    });
    return NextResponse.json({ data: icp });
  } catch (err: any) {
    if (err?.name === "ZodError" || /Unknown catalogue product|Only a Company Owner/.test(String(err?.message))) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Failed") } },
      { status: 500 }
    );
  }
}

/** Archive (soft delete) - audit history is preserved. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  const unauthenticated = contextError(ctx);
  if (unauthenticated) return unauthenticated;
  const denied = authorizeTenant(ctx, {
    module: "company",
    permission: "settings:write",
    activeSubscription: true,
  });
  if (denied) return denied;

  const archived = await archiveIcp(ctx.tenantId!, params.id);
  if (!archived) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "ICP not found" } }, { status: 404 });
  }
  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "icp.archived",
    category: "config",
    targetType: "ideal_customer_profile",
    targetId: params.id,
  });
  return NextResponse.json({ ok: true });
}
