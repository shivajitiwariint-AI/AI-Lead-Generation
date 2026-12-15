export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { resolveBusinessContext } from "@/lib/business-context";
import { suggestBusinessSetup } from "@/lib/business-suggestions";
import { discoveryTemplates } from "@/lib/ai/industry-store";
import { canonicalIndustry } from "@/lib/industry";

/**
 * Unified business context for the current tenant (read-only).
 *
 * GET  -> resolved context + completeness checklist
 * POST -> deterministic setup suggestions for preview (never saves)
 *
 * The same resolver is used by search planning, so the API and the platform
 * always describe the tenant's configuration the same way.
 */
async function loadContext(tenantId: string) {
  const [company, icps, sources, links] = await Promise.all([
    prisma.companyProfile.findUnique({ where: { tenantId } }),
    prisma.idealCustomerProfile.findMany({
      where: { tenantId },
      select: {
        id: true,
        name: true,
        version: true,
        status: true,
        targetIndustries: true,
        locations: true,
        positiveKeywords: true,
        negativeKeywords: true,
        scoreThreshold: true,
        companySize: true,
      },
    }),
    prisma.researchSource.findMany({
      where: { tenantId, approved: true },
      select: { id: true, name: true, sourceType: true, approved: true, url: true },
      take: 100,
    }),
    prisma.iCPProduct.findMany({
      where: { tenantId },
      select: { icpId: true, productName: true },
    }),
  ]);
  return resolveBusinessContext({
    company,
    icps: icps.map((icp) => ({
      ...icp,
      targetIndustries: Array.isArray(icp.targetIndustries) ? icp.targetIndustries.map(String) : [],
      locations: Array.isArray(icp.locations) ? (icp.locations as never[]) : [],
      positiveKeywords: Array.isArray(icp.positiveKeywords) ? icp.positiveKeywords.map(String) : [],
      negativeKeywords: Array.isArray(icp.negativeKeywords) ? icp.negativeKeywords.map(String) : [],
      scoreThreshold: icp.scoreThreshold ?? null,
      products: links.filter((link) => link.icpId === icp.id).map((link) => link.productName),
    })),
    sources,
  });
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company" });
  if (denied) return denied;
  const context = await loadContext(ctx.tenantId);
  return NextResponse.json(context, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(_req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "company", permission: "settings:read" });
  if (denied) return denied;
  const context = await loadContext(ctx.tenantId);
  const template = (await discoveryTemplates()).find(
    (item) => item.industry === canonicalIndustry(context.industry)
  );
  const suggestions = suggestBusinessSetup(context, {
    industrySignals: template?.signals,
    industryNegative: template?.negative,
  });
  return NextResponse.json(
    { suggestions, completeness: context.completeness },
    { headers: { "Cache-Control": "no-store" } }
  );
}
