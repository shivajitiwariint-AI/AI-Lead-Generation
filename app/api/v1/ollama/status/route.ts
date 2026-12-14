export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { getOllamaWorkerStatus, registeredWorkerScopes } from "@/lib/ollama-worker";
import { resolveWorkerScope } from "@/lib/ollama-scope";

/**
 * Ollama local-worker status for this workspace: worker online/offline,
 * heartbeat, installed models, database model availability and recent
 * inference runs. The app never contacts Ollama itself.
 */
export async function GET(req: Request) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai", permission: "integrations:read" });
  if (denied) return denied;

  const tenantId = await resolveWorkerScope(req, ctx);
  if (typeof tenantId !== "string") return tenantId;
  const status = await getOllamaWorkerStatus(tenantId, tenantId !== ctx.tenantId);
  const workspaces = ctx.isSuperAdmin && new URL(req.url).searchParams.get("tenantId") === "platform"
    ? await registeredWorkerScopes(tenantId)
    : [];
  return NextResponse.json({ data: { ...status, workspaces } }, { headers: { "Cache-Control": "no-store" } });
}
