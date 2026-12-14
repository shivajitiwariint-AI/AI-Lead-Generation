export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { enqueueOllamaSync, getOllamaWorkerStatus } from "@/lib/ollama-worker";
import { resolveWorkerScope } from "@/lib/ollama-scope";

/**
 * Ask the local worker to refresh installed Ollama models. The worker performs
 * the actual `GET /api/tags`; the cloud app only queues the job.
 */
export async function POST(req: Request) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const canManage =
    ctx.isSuperAdmin ||
    ctx.permissions.includes("integrations:write") ||
    ctx.permissions.includes("settings:write") ||
    ctx.role === "COMPANY_OWNER" ||
    ctx.role === "COMPANY_ADMIN";
  if (!canManage) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Only workspace admins can sync Ollama models" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai" });
  if (denied) return denied;
  const tenantId = await resolveWorkerScope(req, ctx);
  if (typeof tenantId !== "string") return tenantId;

  const rl = await checkSharedRateLimit(
    [`ollama-sync:tenant:${tenantId}`, `ollama-sync:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many sync requests - wait a minute." } },
      { status: 429 }
    );
  }

  const status = await getOllamaWorkerStatus(tenantId, true);
  if (!status.worker?.online || status.desiredState === "stopped") {
    return NextResponse.json(
      {
        error: {
          code: "WORKER_OFFLINE",
          message:
            "The local Ollama worker is offline. Start it on the machine running Ollama, then retry.",
        },
      },
      { status: 409 }
    );
  }

  if (!status.worker.ollamaReachable) {
    return NextResponse.json(
      { error: { code: "OLLAMA_UNREACHABLE", message: "Start Ollama on the worker machine before syncing." } },
      { status: 409 }
    );
  }
  const job = await enqueueOllamaSync(tenantId);
  await recordAudit({
    tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "ollama.sync_queued",
    category: "ai",
    targetType: "automation_job",
    targetId: job.id,
    metadata: { workerId: status.worker.workerId },
  });

  return NextResponse.json({ ok: true, jobId: job.id });
}
