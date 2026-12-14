export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { prepareOllamaRun } from "@/lib/ollama-worker";
import { resolveWorkerScope } from "@/lib/ollama-scope";

const testSchema = z.object({
  modelKey: z.string().max(200).optional(),
});

const TEST_PROMPT = "Reply with exactly: OK";

/**
 * Queue a real inference test on the local worker with an installed model.
 * Returns the run id the UI polls; never reports success before the worker
 * has actually answered. If the worker is offline or no model is installed,
 * the request fails honestly instead of faking a connection.
 */
export async function POST(req: NextRequest) {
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
      { error: { code: "FORBIDDEN", message: "Only workspace admins can test Ollama" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai" });
  if (denied) return denied;
  const tenantId = await resolveWorkerScope(req, ctx);
  if (typeof tenantId !== "string") return tenantId;

  const rl = await checkSharedRateLimit(
    [`ollama-test:tenant:${tenantId}`, `ollama-test:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many Ollama tests - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const data = testSchema.parse(await req.json().catch(() => ({})));
    const result = await prepareOllamaRun({
      tenantId,
      actorId: ctx.userId,
      modelKey: data.modelKey,
      prompt: TEST_PROMPT,
      purpose: "test",
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: { code: result.code, message: result.message } },
        { status: result.httpStatus }
      );
    }

    await recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "ollama.test_queued",
      category: "ai",
      targetType: "local_inference_run",
      targetId: result.runId,
      metadata: { modelKey: result.modelKey },
    });

    return NextResponse.json({
      ok: true,
      runId: result.runId,
      modelKey: result.modelKey,
      status: "queued",
    });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Test failed") } },
      { status: 500 }
    );
  }
}
