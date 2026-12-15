export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import {
  DISCOVERY_SOURCES,
  runtimeSourceStates,
  summarizeRegistry,
} from "@/lib/discovery-source-registry";

/**
 * Read-only runtime source registry: static source definitions plus this
 * tenant's saved feeds and last successful retrieval. No source settings are
 * duplicated - feeds remain ResearchSource rows.
 */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;
  const [sources, runs] = await Promise.all([
    prisma.researchSource.findMany({
      where: { tenantId: ctx.tenantId, sourceType: "discovery_feed" },
      select: { sourceType: true, url: true, approved: true },
      take: 100,
    }),
    prisma.researchRun.findMany({
      where: { tenantId: ctx.tenantId, discoveryType: "evidence_review" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { createdAt: true, criteria: true },
    }),
  ]);
  return NextResponse.json(
    {
      sources: DISCOVERY_SOURCES,
      summary: summarizeRegistry(),
      runtime: runtimeSourceStates({ sources, runs }),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
