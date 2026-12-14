export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { PlanLimitError, assertPlanCapacity, withTenantCapacityLock } from "@/lib/plan-limits";
import { normalizeCampaignSettings, campaignLeadCounts } from "@/lib/campaigns";
import { prisma } from "@/lib/prisma";

const campaignSchema = z.object({
  name: z.string().min(1),
  objective: z.string().optional(),
  industryId: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  targetAudience: z.string().optional().nullable(),
  locations: z.any().optional(),
  settings: z.any().optional(),
  status: z.string().optional(),
});

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:read" });
  if (denied) return denied;

  const campaigns = await prisma.campaign.findMany({
    where: { tenantId: ctx.tenantId! },
    orderBy: { createdAt: "desc" },
  });

  // CampaignLead has no Prisma relation to Campaign; attach counts manually
  // so the UI keeps its `_count.campaignLeads` shape.
  const counts = await campaignLeadCounts(ctx.tenantId!, campaigns.map((c) => c.id));
  return NextResponse.json(
    campaigns.map((c) => ({ ...c, _count: { campaignLeads: counts.get(c.id) ?? 0 } }))
  );
}

export async function POST(req: NextRequest) {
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
    const data = campaignSchema.parse(body);

    const settings = normalizeCampaignSettings(data.settings);
    const campaign = await withTenantCapacityLock(ctx.tenantId!, async (tx) => {
      await assertPlanCapacity(tx, ctx.tenantId!, "maxCampaigns");
      return tx.campaign.create({
        data: {
          tenantId: ctx.tenantId!,
          name: data.name,
          objective: data.objective ?? null,
          industryId: data.industryId ?? null,
          category: data.category ?? null,
          targetAudience: data.targetAudience ?? null,
          locations: (data.locations ?? (settings.countries.length ? settings.countries : null)) as any,
          settings: settings as any,
          status: data.status ?? "draft",
        },
      });
    });

    return NextResponse.json(campaign, { status: 201 });
  } catch (error: any) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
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
