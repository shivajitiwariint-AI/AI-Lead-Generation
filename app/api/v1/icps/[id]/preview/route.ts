export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { generateIcpQueries, ICP_QUERY_MODES, summarizeIcpPlan } from "@/lib/icp";
import { getIcp } from "@/lib/icp-store";

const previewSchema = z.object({
  mode: z.enum(ICP_QUERY_MODES).optional(),
  location: z.string().trim().max(120).optional(),
  maxQueries: z.number().int().min(1).max(12).optional(),
});

/** Preview the deterministic queries an ICP would produce - no provider call. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company", permission: ["settings:read", "settings:write"] });
  if (denied) return denied;

  const icp = await getIcp(ctx.tenantId, params.id);
  if (!icp) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "ICP not found" } }, { status: 404 });
  }

  const parsed = previewSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Check the preview options." } },
      { status: 400 }
    );
  }

  const plan = generateIcpQueries({
    icp,
    location: parsed.data.location ?? null,
    mode: parsed.data.mode,
    maxQueries: parsed.data.maxQueries,
  });
  return NextResponse.json({ data: plan, summary: summarizeIcpPlan(plan) });
}
