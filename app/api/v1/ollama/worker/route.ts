export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { setLocalWorkerDesiredState } from "@/lib/ollama-worker";

import { resolveWorkerScope } from "@/lib/ollama-scope";

const controlSchema = z.object({
  desiredState: z.enum(["running", "stopped"]),
});

/**
 * Super Admin Start/Stop for the local Ollama worker.
 *
 * The cloud app cannot launch a process on the owner's PC, so this writes the
 * desired state; a small supervisor on that machine starts/stops the worker.
 */
export async function PATCH(req: NextRequest) {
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
      { error: { code: "FORBIDDEN", message: "Only workspace admins can control the worker" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai" });
  if (denied) return denied;

  const tenantId = await resolveWorkerScope(req, ctx);
  if (typeof tenantId !== "string") return tenantId;
  const rl = await checkSharedRateLimit(
    [`ollama-control:tenant:${tenantId}`, `ollama-control:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many worker control changes - slow down." } },
      { status: 429 }
    );
  }

  try {
    const data = controlSchema.parse(await req.json());
    const desiredState = await setLocalWorkerDesiredState({
      tenantId,
      desiredState: data.desiredState,
      actorId: ctx.userId,
    });
    await recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "ollama.worker_control",
      category: "ai",
      targetType: "local_worker",
      targetId: null,
      metadata: { desiredState },
    });
    return NextResponse.json({
      ok: true,
      desiredState,
      note:
        desiredState === "running"
          ? "The supervisor starts the worker within about 10 seconds (if installed)."
          : "The supervisor stops the worker within about 10 seconds (the worker also exits on its own).",
    });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Failed") } },
      { status: 500 }
    );
  }
}
