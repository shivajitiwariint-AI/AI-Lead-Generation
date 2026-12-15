import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { runWorkflow } from "@/lib/ai/orchestrator";
import { executeResearchRun } from "@/lib/ai/research";
import { sendEmail } from "@/lib/ai/email";
import { checkBudget } from "@/lib/ai-gateway";
import { OLLAMA_INFERENCE_JOB, OLLAMA_SYNC_JOB } from "@/lib/ollama-worker";
import { OVERTURE_PLACES_JOB } from "@/lib/overture-jobs";
import { WEBSITE_LIGHTHOUSE_JOB } from "@/lib/website-jobs";
import {
  backoffMs,
  getJobTimeoutMs,
  getLeaseMs,
  isLeaseExpired,
  nextStatusAfterFailure,
  DEFAULT_PER_TENANT_LIMIT,
} from "@/lib/jobs/queue-policy";

/**
 * Requirement 1: the missing piece — an actual executor for AutomationJob rows.
 * The schema + enqueue producers existed, but nothing processed them.
 * drainJobs() claims due pending jobs atomically (CAS) and runs handlers.
 *
 * Master Phase 7 reliability: claimed jobs hold a renewable lease
 * (heartbeat), executions time out into the retry path, stale running jobs
 * are recovered at drain start, exhausted jobs land in dead_letter, and
 * per-tenant gates (status, pause, AI switch, enforced budget) plus a
 * per-tenant claim cap keep one tenant from starving the queue.
 */

export interface DrainResult {
  claimed: number;
  completed: number;
  failed: number;
  deadLettered: number;
  recoveredStale: number;
  skipped: number;
  details: Array<{ id: string; jobType: string; status: string; error?: string }>;
}

const AI_JOB_TYPES = new Set(["workflow.run", "ai.workflow", "research.run"]);
// overture.places is executed only by the owner's local worker (see
// OVERTURE_PLACES_JOB in lib/overture-jobs.ts) and excluded from this drain.

async function claimJob(id: string, leaseMs: number): Promise<boolean> {
  const now = new Date();
  const res = await prisma.automationJob.updateMany({
    where: { id, status: "pending" },
    data: {
      status: "running",
      attempts: { increment: 1 },
      startedAt: now,
      heartbeatAt: now,
      leaseExpiresAt: new Date(now.getTime() + leaseMs),
    },
  });
  return res.count === 1;
}

/** Recover running jobs whose lease expired (crashed/timed-out workers). */
export async function recoverStaleJobs(now: Date = new Date()): Promise<number> {
  const stale = await prisma.automationJob.findMany({
    where: {
      status: "running",
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    take: 100,
    select: { id: true, attempts: true, maxAttempts: true, leaseExpiresAt: true },
  });
  let recovered = 0;
  for (const job of stale) {
    if (!isLeaseExpired(job.leaseExpiresAt, now)) continue;
    const exhausted = job.attempts >= Math.max(1, job.maxAttempts || 1);
    const res = await prisma.automationJob.updateMany({
      where: { id: job.id, status: "running" },
      data: exhausted
        ? {
            status: "dead_letter",
            leaseExpiresAt: null,
            finishedAt: now,
            error: "Lease expired before completion (stale recovery, attempts exhausted)",
          }
        : {
            status: "pending",
            leaseExpiresAt: null,
            error: "Lease expired before completion (stale recovery)",
            runAt: now,
          },
    });
    if (res.count === 1) recovered++;
  }
  return recovered;
}

async function handleJob(job: {
  id: string;
  tenantId: string;
  jobType: string;
  payload: any;
}): Promise<{ ok: boolean; error?: string; terminal?:boolean }> {
  try {
    switch (job.jobType) {
      case "ai.workflow":
      case "workflow.run": {
        const trigger = (job.payload?.trigger as any) ?? "cron";
        const leadId = job.payload?.leadId;
        const workflow = await runWorkflow({
          tenantId: job.tenantId,
          trigger: trigger === "event" ? "event" : trigger === "manual" ? "manual" : "cron",
          leadId,
          actorId: job.payload?.actorId ?? null,
        });
        return workflow.status==="failed" ? {ok:false,error:"Workflow step failed. Review workflow history.",terminal:true} : {ok:true};
      }
      case "research.run": {
        const runId = job.payload?.runId;
        if (!runId) return { ok: false, error: "missing runId" };
        const out = await executeResearchRun({ tenantId: job.tenantId, runId });
        // A terminal research run carries its own status. Never replay an accepted
        // partial result or a denied provider request as a transient worker fault.
        if (!["completed","no_matches"].includes(out.status)) return {ok:false,terminal:true,error:out.status+": "+(out.error??"review research history")};
        return { ok: true };
      }
      case "email.send": {
        const messageId = job.payload?.messageId;
        if (!messageId) return { ok: false, error: "missing messageId" };
        const out = await sendEmail({
          tenantId: job.tenantId,
          messageId,
          actorId: job.payload?.actorId ?? null,
          actorType: "system",
        });
        // Deferred-by-email-layer outcomes (config-required, daily cap,
        // approval invalidated, already in progress) are processed jobs —
        // the message state carries the truth; retrying would burn attempts.
        if (
          !out.sent &&
          (out.configurationRequired || out.dailyCapReached || out.approvalInvalidated || out.inProgress)
        ) {
          return { ok: true };
        }
        if (!out.sent && out.reason) return { ok: false, error: out.reason };
        return { ok: true };
      }
      case "followup.dispatch": {
        // Master Phase 9: draft-for-approval lifecycle (never bare-complete).
        const followupId = job.payload?.followupId;
        if (!followupId) return { ok: false, error: "missing followupId" };
        const { executeFollowupDispatch } = await import("@/lib/followups");
        await executeFollowupDispatch({ tenantId: job.tenantId, followupId });
        return { ok: true };
      }
      case "document.ingest": {
        const docId = job.payload?.documentId;
        if (docId) {
          await prisma.knowledgeDocument.updateMany({
            where: { id: docId, tenantId: job.tenantId },
            data: { status: "processed" },
          });
        }
        await recordAudit({
          tenantId: job.tenantId,
          actorType: "system",
          action: "document.ingested",
          category: "ai",
          targetType: "knowledge_document",
          targetId: docId ?? null,
          metadata: { jobType: job.jobType },
        });
        return { ok: true };
      }
      default:
        return { ok: false, error: `unknown job type: ${job.jobType}` };
    }
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 1000) };
  }
}

export async function drainJobs(opts?: {
  limit?: number;
  now?: Date;
  tenantId?: string;
  perTenantLimit?: number;
}): Promise<DrainResult> {
  const limit = opts?.limit ?? 10;
  const now = opts?.now ?? new Date();
  const leaseMs = getLeaseMs();
  const timeoutMs = getJobTimeoutMs();
  const perTenantLimit = Math.max(1, opts?.perTenantLimit ?? DEFAULT_PER_TENANT_LIMIT);
  // Only the local bridge can execute these jobs. Stale lease recovery still
  // applies so a restarted bridge can reclaim interrupted work.
  const where: any = {
    status: "pending", runAt: { lte: now },
    jobType: { notIn: [OLLAMA_SYNC_JOB, OLLAMA_INFERENCE_JOB, OVERTURE_PLACES_JOB, WEBSITE_LIGHTHOUSE_JOB] },
  };
  if (opts?.tenantId) where.tenantId = opts.tenantId;

  // Recover crashed/timed-out workers' jobs before claiming new work.
  const recoveredStale = await recoverStaleJobs(now).catch(() => 0);

  const candidates = await prisma.automationJob.findMany({
    where,
    orderBy: { runAt: "asc" },
    take: limit,
  });

  const details: DrainResult["details"] = [];
  let completed = 0;
  let failed = 0;
  let deadLettered = 0;
  let claimed = 0;
  let skipped = 0;
  const claimedByTenant = new Map<string, number>();
  const tenantGateCache = new Map<string, { ok: boolean; reason?: string }>();

  async function tenantGate(tenantId: string, jobType: string): Promise<{ ok: boolean; reason?: string }> {
    const key = `${tenantId}:${AI_JOB_TYPES.has(jobType) ? "ai" : "other"}`;
    const cached = tenantGateCache.get(key);
    if (cached) return cached;
    let result: { ok: boolean; reason?: string } = { ok: true };
    try {
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { status: true, automationPaused: true, aiEnabled: true, operatingMode: true },
      });
      if (!tenant) {
        result = { ok: false, reason: "tenant not found" };
      } else if (tenant.status !== "ACTIVE" && tenant.status !== "TRIAL") {
        result = { ok: false, reason: `tenant ${tenant.status.toLowerCase()}` };
      } else if (AI_JOB_TYPES.has(jobType)) {
        if (tenant.automationPaused) result = { ok: false, reason: "automation paused" };
        else if (tenant.aiEnabled === false) result = { ok: false, reason: "AI disabled for tenant" };
        else if (tenant.operatingMode === "FULLY_MANUAL") result = { ok: false, reason: "manual mode" };
        else {
          const budget = await checkBudget(tenantId).catch(() => null);
          if (budget && budget.enforce && !budget.withinBudget) {
            result = { ok: false, reason: "AI budget exceeded (enforced)" };
          }
        }
      }
    } catch {
      result = { ok: false, reason: "tenant gate check failed" };
    }
    tenantGateCache.set(key, result);
    return result;
  }

  for (const job of candidates) {
    // Fairness: cap claims per tenant within one drain.
    const tenantClaims = claimedByTenant.get(job.tenantId) ?? 0;
    if (tenantClaims >= perTenantLimit) {
      skipped++;
      details.push({ id: job.id, jobType: job.jobType, status: "skipped", error: "per-tenant drain limit" });
      continue;
    }

    const gate = await tenantGate(job.tenantId, job.jobType);
    if (!gate.ok) {
      skipped++;
      details.push({ id: job.id, jobType: job.jobType, status: "skipped", error: gate.reason });
      continue;
    }

    const okClaim = await claimJob(job.id, leaseMs);
    if (!okClaim) continue;
    claimed++;
    claimedByTenant.set(job.tenantId, tenantClaims + 1);

    // Heartbeat: renew the lease while the handler runs.
    const heartbeat = setInterval(() => {
      prisma.automationJob
        .updateMany({
          where: { id: job.id, status: "running" },
          data: { leaseExpiresAt: new Date(Date.now() + leaseMs), heartbeatAt: new Date() },
        })
        .catch(() => {});
    }, Math.max(5_000, Math.floor(leaseMs / 3)));
    (heartbeat as any)?.unref?.();

    let result: { ok: boolean; error?: string; terminal?:boolean };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      result = await Promise.race([
        handleJob(job),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Job timed out after ${timeoutMs}ms`)),
            timeoutMs
          );
        }),
      ]);
    } catch (err) {
      result = { ok: false, error: (err as Error).message.slice(0, 1000) };
    } finally {
      clearInterval(heartbeat);
      if (timer) clearTimeout(timer);
    }

    if (result.ok) {
      await prisma.automationJob.update({
        where: { id: job.id },
        data: { status: "completed", error: null, leaseExpiresAt: null, finishedAt: new Date() },
      });
      completed++;
      details.push({ id: job.id, jobType: job.jobType, status: "completed" });
    } else {
      const fresh = await prisma.automationJob.findUnique({
        where: { id: job.id },
        select: { attempts: true, maxAttempts: true },
      });
      const attempts = fresh?.attempts ?? 1;
      const maxAttempts = fresh?.maxAttempts ?? 3;
      const next = result.terminal ? "dead_letter" : nextStatusAfterFailure(attempts, maxAttempts);
      if (next === "dead_letter") {
        await prisma.automationJob.update({
          where: { id: job.id },
          data: {
            status: "dead_letter",
            error: result.error ?? "failed",
            leaseExpiresAt: null,
            finishedAt: new Date(),
          },
        });
        deadLettered++;
        failed++;
        details.push({ id: job.id, jobType: job.jobType, status: "dead_letter", error: result.error });
      } else {
        await prisma.automationJob.update({
          where: { id: job.id },
          data: {
            status: "pending",
            error: result.error ?? null,
            runAt: new Date(Date.now() + backoffMs(attempts)),
            leaseExpiresAt: null,
          },
        });
        details.push({ id: job.id, jobType: job.jobType, status: "pending(retry)", error: result.error });
      }
    }
  }

  return { claimed, completed, failed, deadLettered, recoveredStale, skipped, details };
}

/** Convenience: enqueue then immediately drain (keeps local runs responsive). */
export async function enqueueJob(params: {
  tenantId: string;
  jobType: string;
  payload?: any;
  runAt?: Date;
  autoDrain?: boolean;
}): Promise<string> {
  const row = await prisma.automationJob.create({
    data: {
      tenantId: params.tenantId,
      jobType: params.jobType,
      status: "pending",
      runAt: params.runAt ?? new Date(),
      payload: params.payload ?? {},
    },
  });
  await recordAudit({
    tenantId: params.tenantId,
    actorType: "system",
    action: "job.enqueued",
    category: "workflow",
    targetType: "automation_job",
    targetId: row.id,
    metadata: { jobType: params.jobType },
  });
  if (params.autoDrain !== false) {
    // fire-and-forget so the caller's response isn't blocked, but attempt drain
    drainJobs({ tenantId: params.tenantId, limit: 3 }).catch((e) =>
      console.error("[worker] drain failed:", e)
    );
  }
  return row.id;
}
