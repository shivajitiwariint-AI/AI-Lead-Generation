export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { findDuplicateGroups } from "@/lib/lead-merge";

/** Likely duplicates in this workspace for manual review (never auto-merged). */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;

  const leads = await prisma.lead.findMany({
    where: { tenantId: ctx.tenantId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      name: true,
      company: true,
      email: true,
      phone: true,
      website: true,
      status: true,
    },
  });

  return NextResponse.json(
    { data: findDuplicateGroups(leads) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
