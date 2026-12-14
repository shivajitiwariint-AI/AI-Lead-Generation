export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { recordAudit } from "@/lib/activity";
import { cloneIcp } from "@/lib/icp-store";

/** Clone an ICP profile into a new draft (products validated against the catalogue). */
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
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
    const clone = await cloneIcp({ tenantId: ctx.tenantId, actorId: ctx.userId, id: params.id });
    if (!clone) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "ICP not found" } }, { status: 404 });
    }
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "icp.cloned",
      category: "config",
      targetType: "ideal_customer_profile",
      targetId: clone.id,
      metadata: { sourceId: params.id, name: clone.name },
    });
    return NextResponse.json({ data: clone }, { status: 201 });
  } catch (err: any) {
    if (err?.code === "P2002") {
      return NextResponse.json(
        { error: { code: "CONFLICT", message: "A copy with this name already exists - rename the source first." } },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Failed") } },
      { status: 500 }
    );
  }
}
