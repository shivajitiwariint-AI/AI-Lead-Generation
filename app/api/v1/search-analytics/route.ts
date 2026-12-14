export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { buildSearchAnalytics } from "@/lib/search-analytics";

/**
 * Search analytics for this workspace, aggregated from genuine ResearchRun
 * records (status, stored diagnostics, counts). Unknown measurements stay
 * null instead of being shown as zero.
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "reports", permission: "reports:read" });
  if (denied) return denied;

  const runs = await prisma.researchRun.findMany({
    where: { tenantId: ctx.tenantId },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      status: true,
      createdAt: true,
      discoveryType: true,
      criteria: true,
      foundCount: true,
      createdCount: true,
    },
  });

  return NextResponse.json(
    { data: buildSearchAnalytics(runs), generatedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
