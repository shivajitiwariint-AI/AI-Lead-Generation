export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";

/**
 * Inbound reply inbox (Master Phase 10). Read-only view of classified
 * replies; responding happens through the normal email draft/approval flow.
 */
export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "emails", permission: "messages:read" });
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const intent = searchParams.get("intent") || undefined;
  const matched = searchParams.get("matched");

  const messages = await prisma.message.findMany({
    where: {
      tenantId: ctx.tenantId,
      channel: "email",
      direction: "inbound",
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const filtered = messages.filter((m) => {
    const classification = (m.meta as any)?.classification;
    if (intent && String(classification?.intent ?? "other") !== intent) return false;
    if (matched === "yes" && !m.leadId) return false;
    if (matched === "no" && m.leadId) return false;
    return true;
  });

  const leadIds = Array.from(new Set(filtered.map((m) => m.leadId).filter((v): v is string => Boolean(v))));
  const leads = leadIds.length
    ? await prisma.lead.findMany({
        where: { tenantId: ctx.tenantId, id: { in: leadIds } },
        select: { id: true, name: true, company: true, email: true, status: true },
      })
    : [];
  const leadMap = new Map(leads.map((l) => [l.id, l]));

  const stats = filtered.reduce<Record<string, number>>((acc, m) => {
    const key = String((m.meta as any)?.classification?.intent ?? "other");
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const unmatched = filtered.filter((m) => !m.leadId).length;

  return NextResponse.json({
    data: filtered.map((m) => ({
      ...m,
      lead: m.leadId ? leadMap.get(m.leadId) ?? null : null,
    })),
    stats: { total: filtered.length, unmatched, byIntent: stats },
  });
}
