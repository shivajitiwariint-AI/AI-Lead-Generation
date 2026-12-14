export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { drainJobs, enqueueJob } from "@/lib/jobs/worker";
import { runWorkflow } from "@/lib/ai/orchestrator";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { isFreePlan, isInternalExempt, subscriptionWriteBlocked } from "@/lib/subscription-policy";

function secretMatches(provided: string, secret: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  // Fail closed: when CRON_SECRET is unset/short, nobody can authenticate.
  // (Previously `Bearer undefined` would have matched an unset secret.)
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!secret || secret.length < 16) {
    return NextResponse.json(
      { error: { code: "NOT_CONFIGURED", message: "Cron secret is not configured" } },
      { status: 503 }
    );
  }
  const authHeader = req.headers.get("authorization") ?? "";
  const provided = authHeader.replace(/^Bearer\s+/i, "");
  if (!secretMatches(provided, secret)) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Invalid cron secret" } },
      { status: 401 }
    );
  }

  try {
    const now = new Date();

    // 0. Subscription lifecycle (S3): mark paid subscriptions whose period
    // has ended as EXPIRED. Free/internal subscriptions are exempt. Data is
    // never deleted — expiry only restricts writes/AI (see api-guard).
    let expiredSubscriptions = 0;
    try {
      const candidates = await prisma.subscription.findMany({
        where: {
          status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
          currentPeriodEnd: { lt: now },
        },
        take: 200,
        select: { id: true, tenantId: true, planId: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, entitlementsOverride: true },
      });
      const planCache = new Map<string, { slug: string | null; priceMonthly: number | null }>();
      for (const sub of candidates) {
        if (!planCache.has(sub.planId)) {
          const plan = await prisma.plan.findUnique({
            where: { id: sub.planId },
            select: { slug: true, priceMonthly: true },
          });
          planCache.set(sub.planId, plan ?? { slug: null, priceMonthly: null });
        }
        const plan = planCache.get(sub.planId)!;
        if (isFreePlan(plan) || isInternalExempt(sub)) continue;
        if (!subscriptionWriteBlocked(sub, plan, now)) continue;
        const updated = await prisma.subscription.updateMany({
          where: { id: sub.id, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
          data: { status: "EXPIRED" },
        });
        if (updated.count > 0) {
          expiredSubscriptions++;
          await recordAudit({
            tenantId: sub.tenantId,
            actorType: "system",
            action: "subscription.expired",
            category: "config",
            targetType: "subscription",
            targetId: sub.id,
            metadata: { planSlug: plan.slug, previousStatus: sub.status },
          }).catch(() => {});
        }
      }
    } catch (err) {
      logger.error("[cron] subscription expiry pass failed:", (err as Error).message);
    }

    // 0b. Meeting reminders (Master Phase 12): scheduled meetings starting
    // within 24h get exactly one reminder task + activity for the owner.
    // Nothing is sent externally; the reminder is a CRM to-do.
    let meetingReminders = 0;
    try {
      const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const dueMeetings = await prisma.meeting.findMany({
        where: {
          status: "scheduled",
          reminderSentAt: null,
          startsAt: { gte: now, lte: soon },
        },
        take: 50,
        select: { id: true, tenantId: true, leadId: true, title: true, startsAt: true },
      });
      for (const meeting of dueMeetings) {
        // CAS claim: a concurrent cron run cannot create a duplicate.
        const claimed = await prisma.meeting.updateMany({
          where: { id: meeting.id, reminderSentAt: null },
          data: { reminderSentAt: now },
        });
        if (claimed.count === 0) continue;

        const lead = await prisma.lead.findFirst({
          where: { id: meeting.leadId, tenantId: meeting.tenantId },
          select: { ownerId: true },
        });
        if (lead) {
          const title = `Meeting reminder: ${meeting.title}`.slice(0, 300);
          const existingTask = await prisma.leadTask.findFirst({
            where: {
              tenantId: meeting.tenantId,
              leadId: meeting.leadId,
              title,
              status: "open",
            },
            select: { id: true },
          });
          if (!existingTask) {
            await prisma.leadTask.create({
              data: {
                tenantId: meeting.tenantId,
                leadId: meeting.leadId,
                title,
                notes: `Meeting starts ${meeting.startsAt.toISOString()}.`,
                dueAt: meeting.startsAt,
                priority: "high",
                status: "open",
                assignedTo: lead.ownerId,
              },
            });
          }
          await recordLeadActivity({
            tenantId: meeting.tenantId,
            leadId: meeting.leadId,
            actorId: null,
            activityType: "meeting_reminder",
            payload: { meetingId: meeting.id, startsAt: meeting.startsAt.toISOString() },
          }).catch(() => {});
        }
        meetingReminders++;
      }
    } catch (err) {
      logger.error("[cron] meeting reminder pass failed:", (err as Error).message);
    }

    // 0c. Recover orphaned AI quota reservations left by crashed requests.
    // Live reservations are deleted/finalized by the request itself; anything
    // older than six hours with a reservation request id is an orphan.
    let releasedReservations = 0;
    try {
      const cutoff = new Date(now.getTime() - 6 * 60 * 60 * 1000);
      const stale = await prisma.aIUsageLog.findMany({
        where: { requestId: { startsWith: "reservation:" }, createdAt: { lt: cutoff } },
        select: { id: true },
        take: 500,
      });
      if (stale.length) {
        const removed = await prisma.aIUsageLog.deleteMany({
          where: { id: { in: stale.map((row) => row.id) } },
        });
        releasedReservations = removed.count;
      }
    } catch (err) {
      logger.error("[cron] AI reservation cleanup failed:", (err as Error).message);
    }

    // 1. Claim due follow-ups and enqueue dispatch jobs (existing behaviour).
    const dueFollowups = await prisma.followupTask.findMany({
      where: { status: "pending", dueAt: { lte: now } },
      take: 100,
    });
    const claimed: string[] = [];
    for (const followup of dueFollowups) {
      // Master Phase 9: do not mark "running" here — the worker handler
      // CAS-claims pending → draft_generated, so duplicate jobs are safe
      // and tasks never strand in an off-lifecycle state.
      claimed.push(followup.id);
      await prisma.automationJob.create({
        data: {
          tenantId: followup.tenantId,
          jobType: "followup.dispatch",
          status: "pending",
          runAt: new Date(),
          payload: { followupId: followup.id },
        },
      });
    }

    // 1b. Campaign discovery (Master Phase 9): for each active campaign that
    // is due per its schedule, enqueue research runs that feed its pipeline.
    // Daily discovery limits count today's campaign-linked leads.
    let campaignRuns = 0;
    try {
      const { normalizeCampaignSettings, campaignScheduleDue } = await import("@/lib/campaigns");
      const activeCampaigns = await prisma.campaign.findMany({
        where: { status: "active" },
        select: { id: true, tenantId: true, category: true, settings: true, locations: true },
        take: 50,
      });
      for (const campaign of activeCampaigns) {
        const settings = normalizeCampaignSettings(campaign.settings);
        const lastRun = await prisma.researchRun.findFirst({
          where: { tenantId: campaign.tenantId, criteria: { path: "$.campaignId", equals: campaign.id } as any },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        });
        if (!campaignScheduleDue(lastRun?.createdAt ?? null, settings.scheduleEveryHours, now)) continue;

        const discoveredToday = await prisma.campaignLead.count({
          where: { tenantId: campaign.tenantId, campaignId: campaign.id, createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) } },
        });
        const remaining = settings.dailyDiscoveryLimit - discoveredToday;
        if (remaining <= 0) continue;

        const countries = settings.countries.length ? settings.countries : [null];
        for (const country of countries) {
          const run = await prisma.researchRun.create({
            data: {
              tenantId: campaign.tenantId,
              query: [
                settings.keywords.join(", "),
                settings.industries[0] ?? "",
                country ? `Location: ${country}` : "",
              ].filter(Boolean).join(". ").slice(0, 500) || "Find new B2B customers matching our target market.",
              discoveryType: "potential_businesses",
              criteria: {
                campaignId: campaign.id,
                discoveryType: "potential_businesses",
                ...(settings.industries[0] ? { industry: settings.industries[0] } : {}),
                ...(settings.keywords.length ? { keywords: settings.keywords.join(", ") } : {}),
                ...(country ? { location: country } : {}),
                maxResults: Math.min(settings.dailyDiscoveryLimit, remaining),
              },
              status: "pending",
            },
          });
          // Queue execution; the worker runs the existing research pipeline
          // (provenance, subscription and quota gates included).
          await enqueueJob({
            tenantId: campaign.tenantId,
            jobType: "research.run",
            payload: { runId: run.id },
            autoDrain: false,
          });
          campaignRuns++;
        }
      }
    } catch (err) {
      logger.error("[cron] campaign discovery failed:", (err as Error).message);
    }

    // 2. Trigger the autonomous workflow for active tenants in AI modes.
    const tenants = await prisma.tenant.findMany({
      where: { status: "ACTIVE", automationPaused: false },
      select: { id: true, operatingMode: true },
    });
    const workflowRuns: string[] = [];
    for (const t of tenants) {
      if (t.operatingMode === "FULLY_MANUAL") continue;
      try {
        const r = await runWorkflow({ tenantId: t.id, trigger: "cron", actorId: null });
        workflowRuns.push(r.runId);
      } catch (err) {
        logger.error("[cron] workflow failed for", t.id, (err as Error).message);
      }
    }

    // 3. Drain the job queue.
    const drain = await drainJobs({ limit: 25, now });

    return NextResponse.json({
      claimedFollowups: claimed.length,
      campaignRuns,
      workflowRuns: workflowRuns.length,
      expiredSubscriptions,
      meetingReminders,
      releasedReservations,
      drained: drain,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Internal server error" } },
      { status: 500 }
    );
  }
}

/**
 * Vercel Cron invokes scheduled routes with GET (and sends
 * `Authorization: Bearer $CRON_SECRET`). Alias GET to the same
 * authenticated handler so hosting-compatible schedules actually run.
 */
export async function GET(req: NextRequest) {
  return POST(req);
}
