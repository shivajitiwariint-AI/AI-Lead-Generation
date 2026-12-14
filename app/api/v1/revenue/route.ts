export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { buildRevenueReport, toRevenueDeals } from "@/lib/revenue";

/**
 * Revenue attribution report (Master Phase 11).
 *
 * Genuine revenue excludes mock_demo and unknown-origin leads. First-linked
 * campaign wins attribution so a lead in multiple campaigns is not counted
 * twice. The raw rows stay available in the database; this endpoint only
 * aggregates recorded deal facts (never estimates).
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "pipeline", permission: "leads:read" });
  if (denied) return denied;

  const tenantId = ctx.tenantId;

  const [leads, sourceRows, campaignLinks, campaigns] = await Promise.all([
    prisma.lead.findMany({
      where: { tenantId },
      select: {
        id: true,
        status: true,
        dataOrigin: true,
        dealValue: true,
        paymentStatus: true,
        closedAt: true,
        createdAt: true,
      },
    }),
    prisma.leadSource.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: { leadId: true, sourceType: true },
    }),
    prisma.campaignLead.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: { leadId: true, campaignId: true },
    }),
    prisma.campaign.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    }),
  ]);

  const sourceByLead = new Map<string, string>();
  for (const row of sourceRows) {
    if (!sourceByLead.has(row.leadId)) sourceByLead.set(row.leadId, row.sourceType);
  }

  const campaignNames = new Map(campaigns.map((c) => [c.id, c.name]));
  const campaignByLead = new Map<string, { id: string; name: string }>();
  for (const link of campaignLinks) {
    if (campaignByLead.has(link.leadId)) continue;
    campaignByLead.set(link.leadId, {
      id: link.campaignId,
      name: campaignNames.get(link.campaignId) ?? "Campaign",
    });
  }

  const report = buildRevenueReport(
    toRevenueDeals({ leads, sourceByLead, campaignByLead })
  );

  return NextResponse.json({
    ...report,
    generatedAt: new Date().toISOString(),
    dataQuality: {
      wonWithoutValue: report.genuine.wonWithoutValue,
      excludedDeals: report.excluded.totalCount,
      note:
        "Genuine revenue counts won deals with a recorded amount for live/manual/first-party origins. Mock/demo and unknown-origin deals are excluded and shown separately.",
    },
  });
}
