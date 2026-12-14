export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { getOllamaRun } from "@/lib/ollama-worker";
import { resolveWorkerScope } from "@/lib/ollama-scope";

/** Poll one local Ollama inference run (tenant-scoped). */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai", permission: "integrations:read" });
  if (denied) return denied;

  const tenantId = await resolveWorkerScope(_req, ctx);
  if (typeof tenantId !== "string") return tenantId;
  const run = await getOllamaRun(tenantId, params.id, tenantId !== ctx.tenantId);
  if (!run) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Inference run not found" } },
      { status: 404 }
    );
  }
  return NextResponse.json({ data: run });
}
