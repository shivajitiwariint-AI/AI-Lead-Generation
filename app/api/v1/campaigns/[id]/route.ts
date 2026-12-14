export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { normalizeCampaignSettings, snapshotCampaignAudience, campaignLeadCounts } from "@/lib/campaigns";
import { isOpenLeadStatus } from "@/lib/lead-status";
import { isGenuineRevenueOrigin, parseDealValue } from "@/lib/revenue";

const updateCampaignSchema = z.object({
  name: z.string().min(1).optional(),
  status: z.enum(["draft", "active", "paused", "cancelled"]).optional(),
  objective: z.string().optional(),
  category: z.string().optional().nullable(),
  targetAudience: z.string().optional().nullable(),
  locations: z.any().optional(),
  settings: z.any().optional(),
});

/**
 * Campaign detail + activity reporting (Master Phase 9). Counts derive from
 * the campaign's audience snapshot and linked follow-ups; message counts are
 * scoped to snapshot leads after activation.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:read" });
  if (denied) return denied;

  const campaign = await prisma.campaign.findFirst({
    where: { id: params.id, tenantId: ctx.tenantId! },
  });
  if (!campaign) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Campaign not found" } },
      { status: 404 }
    );
  }

  const links = await prisma.campaignLead.findMany({
    where: { tenantId: ctx.tenantId!, campaignId: campaign.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { leadId: true, status: true, createdAt: true },
  });
  const leadIds = links.map((l) => l.leadId);
  const leads = leadIds.length
    ? await prisma.lead.findMany({
        where: { tenantId: ctx.tenantId!, id: { in: leadIds } },
        select: {
          id: true,
          name: true,
          company: true,
          email: true,
          status: true,
          score: true,
          dataOrigin: true,
          dealValue: true,
          paymentStatus: true,
          closedAt: true,
        },
      })
    : [];
  const leadMap = new Map(leads.map((l) => [l.id, l]));

  // Real revenue attributed to this campaign's snapshot (Master Phase 11).
  // Demo/unknown-origin deals are reported apart so they never inflate it.
  const genuineWon = leads.filter(
    (l) => l.status === "won" && isGenuineRevenueOrigin(l.dataOrigin)
  );
  const demoWon = leads.filter(
    (l) => l.status === "won" && !isGenuineRevenueOrigin(l.dataOrigin)
  );
  const openDeals = leads.filter((l) => isOpenLeadStatus(l.status));
  const sumDealValue = (rows: typeof leads) =>
    rows.reduce((sum, l) => sum + (parseDealValue(l.dealValue) ?? 0), 0);
  const revenue = {
    genuineWonCount: genuineWon.length,
    genuineWonValue: sumDealValue(genuineWon),
    demoWonCount: demoWon.length,
    demoWonValue: sumDealValue(demoWon),
    openDealCount: openDeals.length,
    openPipelineValue: sumDealValue(openDeals),
  };

  const messageCounts = leadIds.length
    ? await prisma.message.groupBy({
        by: ["status"],
        where: {
          tenantId: ctx.tenantId!,
          leadId: { in: leadIds },
          createdAt: { gte: campaign.createdAt },
        },
        _count: { _all: true },
      })
    : [];
  const followupCounts = await prisma.followupTask.groupBy({
    by: ["status"],
    where: { tenantId: ctx.tenantId!, campaignId: campaign.id },
    _count: { _all: true },
  });

  const countMap = (rows: { status: string; _count: { _all: number } }[]) =>
    Object.fromEntries(rows.map((r) => [r.status, r._count._all]));

  return NextResponse.json({
    ...campaign,
    _count: { campaignLeads: links.length },
    reporting: {
      audienceByStatus: links.reduce<Record<string, number>>((acc, l) => {
        acc[l.status] = (acc[l.status] ?? 0) + 1;
        return acc;
      }, {}),
      messagesByStatus: countMap(messageCounts as any),
      followupsByStatus: countMap(followupCounts as any),
      revenue,
    },
    recentLeads: links.slice(0, 25).map((l) => ({
      linkedAt: l.createdAt,
      linkStatus: l.status,
      lead: leadMap.get(l.leadId) ?? null,
    })),
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:write" });
  if (denied) return denied;

  try {
    const body = await req.json();
    const data = updateCampaignSchema.parse(body);

    const existing = await prisma.campaign.findFirst({
      where: { id: params.id, tenantId: ctx.tenantId! },
    });
    if (!existing) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Campaign not found" } },
        { status: 404 }
      );
    }

    const settings =
      data.settings !== undefined
        ? normalizeCampaignSettings(data.settings)
        : normalizeCampaignSettings(existing.settings);

    const campaign = await prisma.campaign.update({
      where: { id: params.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.objective !== undefined ? { objective: data.objective } : {}),
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.targetAudience !== undefined ? { targetAudience: data.targetAudience } : {}),
        ...(data.locations !== undefined
          ? { locations: data.locations as any }
          : settings.countries.length
            ? { locations: settings.countries as any }
            : {}),
        ...(data.settings !== undefined ? { settings: settings as any } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });

    // Activation: snapshot the audience (idempotent; adds any new matches).
    let snapshot: { matched: number; linked: number } | null = null;
    if (data.status === "active" && existing.status !== "active") {
      snapshot = await snapshotCampaignAudience({
        tenantId: ctx.tenantId!,
        campaignId: campaign.id,
        settings: campaign.settings,
      });
      await recordAudit({
        tenantId: ctx.tenantId!,
        actorId: ctx.userId,
        actorType: "user",
        action: "campaign.activated",
        category: "workflow",
        targetType: "campaign",
        targetId: campaign.id,
        metadata: { matched: snapshot.matched, linked: snapshot.linked },
      });
    } else if (data.status === "paused" && existing.status === "active") {
      await recordAudit({
        tenantId: ctx.tenantId!,
        actorId: ctx.userId,
        actorType: "user",
        action: "campaign.paused",
        category: "workflow",
        targetType: "campaign",
        targetId: campaign.id,
        metadata: {},
      });
    }

    const fresh = await prisma.campaign.findUnique({
      where: { id: params.id },
    });
    const counts = await campaignLeadCounts(ctx.tenantId!, [params.id]);

    return NextResponse.json({
      ...(fresh ?? campaign),
      _count: { campaignLeads: counts.get(params.id) ?? 0 },
      ...(snapshot ? { audienceSnapshot: snapshot } : {}),
    });
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:write" });
  if (denied) return denied;

  await prisma.campaign.delete({
    where: { id: params.id, tenantId: ctx.tenantId! },
  });

  return NextResponse.json({ ok: true });
}
