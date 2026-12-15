import { prisma } from "@/lib/prisma";
import { getTenantPlanLimits, withTenantCapacityLock } from "@/lib/plan-limits";
import { validateWebsiteUrl } from "@/lib/ai/website-probe";
import { OvertureQuotaError } from "@/lib/overture-jobs";

/**
 * Tenant-authorized website.lighthouse job enqueue (M03).
 *
 * Mirrors the Overture job pattern: the API only enqueues an AutomationJob;
 * the owner's local worker runs Lighthouse/Chromium and writes a
 * tenant-scoped ResearchRun observation. One attempt only (browser runs are
 * expensive), 30-minute queue expiry, plan dataSourceDaily quota applies.
 */

export const WEBSITE_LIGHTHOUSE_JOB = "website.lighthouse";
export const WEBSITE_JOB_EXPIRES_MS = 30 * 60 * 1000;

export type EnqueueWebsiteResult = {
  job: { id: string; status: string; createdAt: Date; payload: unknown };
  duplicate: boolean;
};

export async function enqueueWebsiteJob(params: {
  tenantId: string;
  actorId: string;
  url: string;
  timeoutMs?: number;
}): Promise<EnqueueWebsiteResult> {
  const validation = validateWebsiteUrl(params.url);
  if (!validation.ok) {
    const err = new Error(validation.message) as Error & { code?: string; status?: number };
    err.code = validation.code;
    err.status = 400;
    throw err;
  }
  const timeoutMs =
    Number.isInteger(params.timeoutMs) && (params.timeoutMs as number) >= 5000 && (params.timeoutMs as number) <= 120000
      ? (params.timeoutMs as number)
      : 90000;
  return withTenantCapacityLock(params.tenantId, async (tx) => {
    const now = new Date();
    const recent = await tx.automationJob.findMany({
      where: { tenantId: params.tenantId, jobType: WEBSITE_LIGHTHOUSE_JOB },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, status: true, createdAt: true, payload: true },
    });
    for (const row of recent) {
      const payload = row.payload as { url?: unknown; expiresAt?: unknown } | null;
      const expired =
        typeof payload?.expiresAt === "string" && Date.parse(payload.expiresAt) < now.getTime();
      if (payload?.url === validation.url && ["pending", "running"].includes(row.status) && !expired) {
        return { job: row, duplicate: true };
      }
    }
    const limits = await getTenantPlanLimits(params.tenantId, tx);
    if (limits.dataSourceDaily !== null) {
      const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const used = await tx.automationJob.count({
        where: {
          tenantId: params.tenantId,
          jobType: WEBSITE_LIGHTHOUSE_JOB,
          createdAt: { gte: dayStart },
          status: { not: "cancelled" },
        },
      });
      if (used >= limits.dataSourceDaily) {
        throw new OvertureQuotaError(
          `Daily data-source run limit reached (${limits.dataSourceDaily}). Try again tomorrow.`
        );
      }
    }
    const job = await tx.automationJob.create({
      data: {
        tenantId: params.tenantId,
        jobType: WEBSITE_LIGHTHOUSE_JOB,
        status: "pending",
        attempts: 0,
        maxAttempts: 1,
        runAt: now,
        payload: {
          url: validation.url,
          hostname: validation.hostname,
          timeoutMs,
          expiresAt: new Date(now.getTime() + WEBSITE_JOB_EXPIRES_MS).toISOString(),
          requestedBy: params.actorId,
          source: "lighthouse_local",
        },
      },
      select: { id: true, status: true, createdAt: true, payload: true },
    });
    return { job, duplicate: false };
  });
}

/** Tenant-scoped ResearchRun written by the local worker for a website job. */
export async function getWebsiteResearchRun(tenantId: string, jobId: string) {
  const runs = await prisma.researchRun.findMany({
    where: { tenantId, discoveryType: "website_lighthouse" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return runs.find((run) => (run.criteria as { jobId?: unknown } | null)?.jobId === jobId) ?? null;
}
