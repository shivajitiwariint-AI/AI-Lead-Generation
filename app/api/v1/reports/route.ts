export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { GENUINE_REVENUE_EXCLUDED_ORIGINS } from "@/lib/revenue";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "reports", permission: "reports:read" });
  if (denied) return denied;

  const tenantId = ctx.tenantId!;

  const [totalLeads, genuineLeads, leadsByStatus, leadsBySource, leadsByOrigin, leadsByVerification, conversions, demoWon] =
    await Promise.all([
      prisma.lead.count({ where: { tenantId } }),
      prisma.lead.count({
        where: {
          tenantId,
          dataOrigin: { notIn: [...GENUINE_REVENUE_EXCLUDED_ORIGINS] },
        },
      }),
      prisma.lead.groupBy({
        by: ["status"],
        where: { tenantId },
        _count: { status: true },
      }),
      prisma.leadSource.groupBy({
        by: ["sourceType"],
        where: { tenantId },
        _count: { sourceType: true },
      }),
      // Master Phase 3: real vs mock/demo vs unknown separation.
      prisma.lead.groupBy({
        by: ["dataOrigin"],
        where: { tenantId },
        _count: { dataOrigin: true },
      }),
      prisma.lead.groupBy({
        by: ["verificationStatus"],
        where: { tenantId },
        _count: { verificationStatus: true },
      }),
      // Master Phase 11: genuine won deals only in the headline conversion.
      prisma.lead.count({
        where: {
          tenantId,
          status: "won",
          dataOrigin: { notIn: [...GENUINE_REVENUE_EXCLUDED_ORIGINS] },
        },
      }),
      prisma.lead.count({
        where: {
          tenantId,
          status: "won",
          dataOrigin: { in: [...GENUINE_REVENUE_EXCLUDED_ORIGINS] },
        },
      }),
    ]);

    return NextResponse.json({
      totalLeads,
      genuineLeads,
      leadsByStatus: leadsByStatus.map((s) => ({
        status: s.status,
        count: s._count.status,
      })),
      leadsBySource: leadsBySource.map((s) => ({
        source: s.sourceType,
        count: s._count.sourceType,
      })),
      leadsByOrigin: leadsByOrigin.map((s) => ({
        origin: s.dataOrigin,
        count: s._count.dataOrigin,
      })),
      leadsByVerification: leadsByVerification.map((s) => ({
        status: s.verificationStatus,
        count: s._count.verificationStatus,
      })),
      conversionRate: genuineLeads > 0 ? (conversions / genuineLeads) * 100 : 0,
      wonCount: conversions,
      demoWonCount: demoWon,
    });
}
