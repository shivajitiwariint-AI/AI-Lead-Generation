export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { OvertureQuotaError, getOvertureWorkerAvailability } from "@/lib/overture-jobs";
import { WEBSITE_LIGHTHOUSE_JOB, enqueueWebsiteJob } from "@/lib/website-jobs";

const bodySchema = z
  .object({
    url: z.string().trim().min(8).max(500),
    timeoutMs: z.number().int().min(5000).max(120000).optional(),
    authorized: z.literal(true),
  })
  .strict();

const json = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
const fail = (code: string, message: string, status: number) =>
  json({ error: { code, message } }, status);

/**
 * POST /api/v1/research/website-jobs
 * Enqueues a website.lighthouse job for the authenticated tenant (202).
 * The analysis itself runs later on the owner's local worker; poll
 * GET /api/v1/jobs/[id] for the linked ResearchRun observation.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) return fail("UNAUTHENTICATED", "Sign in required", 401);
  const denied = authorizeTenant(ctx, {
    module: "research",
    permission: "leads:write",
    activeSubscription: true,
  });
  if (denied) return denied;
  if (ctx.tenantSlug === "platform") return fail("FORBIDDEN", "Select a company workspace.", 403);

  const rl = await checkSharedRateLimit(
    [`website-job:tenant:${ctx.tenantId}`, `website-job:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) return fail("RATE_LIMIT", "Too many website analysis submissions - wait a minute.", 429);

  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await req.json());
  } catch (error) {
    if (error instanceof z.ZodError) {
      return fail("VALIDATION_ERROR", "Provide a public HTTPS website URL and authorized:true.", 400);
    }
    return fail("VALIDATION_ERROR", "Provide a public HTTPS website URL and authorized:true.", 400);
  }

  try {
    const { job, duplicate } = await enqueueWebsiteJob({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      url: input.url,
      timeoutMs: input.timeoutMs,
    });
    if (!duplicate) {
      await recordAudit({
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        actorType: "user",
        action: "website.job.enqueued",
        category: "research",
        targetType: "automation_job",
        targetId: job.id,
        metadata: { jobType: WEBSITE_LIGHTHOUSE_JOB },
      });
    }
    const worker = await getOvertureWorkerAvailability(ctx.tenantId);
    return json(
      {
        jobId: job.id,
        id: job.id,
        jobType: WEBSITE_LIGHTHOUSE_JOB,
        status: job.status,
        duplicate,
        createdAt: job.createdAt.toISOString(),
        worker,
        note: "Website analysis queued for the local worker. Poll GET /api/v1/jobs/<jobId> for the observation.",
      },
      202
    );
  } catch (error) {
    if (error instanceof OvertureQuotaError) return fail(error.code, error.message, error.status);
    const coded = error as Error & { code?: string; status?: number };
    if (coded.code && coded.status) return fail(coded.code, coded.message, coded.status);
    return fail("SERVER_ERROR", "The website analysis could not be queued.", 500);
  }
}
