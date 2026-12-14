import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { automationOutreachWhere } from "@/lib/lead-provenance";

/**
 * Campaign settings + audience snapshot (Master Phase 9).
 * Settings ride the existing Campaign.settings JSON; this module is the
 * single normalizer + snapshot query builder. Execution reuses the
 * orchestrator/research/email pipeline and all of its gates.
 */

export interface CampaignSettings {
  productName: string | null;
  industries: string[];
  keywords: string[];
  countries: string[];
  /** Approved ICP profiles this campaign searches with. */
  icpIds: string[];
  dailyDiscoveryLimit: number;
  dailyCommunicationLimit: number;
  snapshotLimit: number;
  scheduleEveryHours: number;
  approvalRequired: true;
}

export const DEFAULT_CAMPAIGN_SETTINGS: CampaignSettings = {
  productName: null,
  industries: [],
  keywords: [],
  countries: [],
  icpIds: [],
  dailyDiscoveryLimit: 20,
  dailyCommunicationLimit: 10,
  snapshotLimit: 200,
  scheduleEveryHours: 24,
  approvalRequired: true,
};

function cleanList(value: unknown, maxItems = 30): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const s = item.trim().slice(0, 100);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanLimit(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function normalizeCampaignSettings(raw: unknown): CampaignSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    productName:
      typeof r.productName === "string" && r.productName.trim()
        ? r.productName.trim().slice(0, 200)
        : null,
    industries: cleanList(r.industries),
    keywords: cleanList(r.keywords),
    countries: cleanList(r.countries),
    icpIds: cleanList(r.icpIds, 5),
    dailyDiscoveryLimit: cleanLimit(r.dailyDiscoveryLimit, DEFAULT_CAMPAIGN_SETTINGS.dailyDiscoveryLimit, 1, 100),
    dailyCommunicationLimit: cleanLimit(
      r.dailyCommunicationLimit,
      DEFAULT_CAMPAIGN_SETTINGS.dailyCommunicationLimit,
      1,
      500
    ),
    snapshotLimit: cleanLimit(r.snapshotLimit, DEFAULT_CAMPAIGN_SETTINGS.snapshotLimit, 1, 1000),
    scheduleEveryHours: cleanLimit(r.scheduleEveryHours, DEFAULT_CAMPAIGN_SETTINGS.scheduleEveryHours, 1, 720),
    // Human approval is mandatory for campaign communications — not configurable off.
    approvalRequired: true,
  };
}

/**
 * Audience snapshot filter: provenance-eligible, emailable leads matching
 * the campaign settings. Snapshot rows are materialized as CampaignLead
 * records at activation time.
 */
export function buildAudienceWhere(
  tenantId: string,
  settings: CampaignSettings
): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = {
    tenantId,
    email: { not: null },
    status: { notIn: ["won", "lost", "disqualified", "unsubscribed"] },
    ...automationOutreachWhere,
  };

  const or: Prisma.LeadWhereInput[] = [];
  if (settings.productName) {
    or.push({ recommendedProduct: settings.productName });
  }
  for (const industry of settings.industries) {
    or.push({ industry: { contains: industry } });
  }
  for (const keyword of settings.keywords) {
    or.push({ requirement: { contains: keyword } });
    or.push({ company: { contains: keyword } });
    or.push({ industry: { contains: keyword } });
  }
  if (or.length === 0) {
    // No targeting settings: whole eligible audience (capped by snapshotLimit).
  } else {
    where.OR = or;
  }

  if (settings.countries.length > 0) {
    where.AND = [
      {
        OR: settings.countries.map((country) => ({
          location: { contains: country },
        })),
      },
    ];
  }
  return where;
}

/**
 * Audience link counts per campaign (CampaignLead has no Prisma relation
 * back to Campaign, so `_count` is unavailable; use a grouped query).
 */
export async function campaignLeadCounts(
  tenantId: string,
  campaignIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!campaignIds.length) return counts;
  const grouped = await prisma.campaignLead.groupBy({
    by: ["campaignId"],
    where: { tenantId, campaignId: { in: campaignIds } },
    _count: { _all: true },
  });
  for (const row of grouped) {
    counts.set(row.campaignId, row._count._all);
  }
  return counts;
}

export function campaignScheduleDue(
  lastRunAt: Date | null | undefined,
  everyHours: number,
  now: Date = new Date()
): boolean {
  if (!lastRunAt) return true;
  return now.getTime() - lastRunAt.getTime() >= Math.max(1, everyHours) * 3600000;
}

/**
 * Materialize the campaign audience snapshot: eligible leads matching the
 * campaign settings become CampaignLead rows (status "snapshot").
 * Idempotent via the (campaignId, leadId) unique constraint.
 */
export async function snapshotCampaignAudience(params: {
  tenantId: string;
  campaignId: string;
  settings: unknown;
}): Promise<{ matched: number; linked: number }> {
  const settings = normalizeCampaignSettings(params.settings);
  const leads = await prisma.lead.findMany({
    where: buildAudienceWhere(params.tenantId, settings),
    orderBy: { score: "desc" },
    take: settings.snapshotLimit,
    select: { id: true },
  });
  if (leads.length) {
    await prisma.campaignLead.createMany({
      data: leads.map((l) => ({
        tenantId: params.tenantId,
        campaignId: params.campaignId,
        leadId: l.id,
        status: "snapshot",
      })),
      skipDuplicates: true,
    });
  }
  const total = await prisma.campaignLead.count({
    where: { tenantId: params.tenantId, campaignId: params.campaignId },
  });
  await prisma.campaign.update({
    where: { id: params.campaignId },
    data: {
      settings: {
        ...settings,
        audienceSnapshot: { at: new Date().toISOString(), matched: leads.length, totalLinks: total },
      } as any,
    },
  });
  return { matched: leads.length, linked: total };
}
