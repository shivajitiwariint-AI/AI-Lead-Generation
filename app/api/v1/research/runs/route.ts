export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { executeResearchRun } from "@/lib/ai/research";
import { normalizeDiscoveryType, parseDiscoveryType } from "@/lib/ai/discovery-types";
import { enqueueJob } from "@/lib/jobs/worker";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;
  const runs = await prisma.researchRun.findMany({
    where: { tenantId: ctx.tenantId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json(runs);
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, {
    module: "research",
    permission: "leads:write",
    aiAction: true,
  });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`research:tenant:${ctx.tenantId}`, `research:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many research runs — wait a minute and try again." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    if (body.sourceId && (typeof body.sourceId !== "string" || !await prisma.researchSource.findFirst({
      where: { id: body.sourceId, tenantId: ctx.tenantId, approved: true, NOT: { sourceType: { startsWith: "discovery_" } } },
      select: { id: true },
    }))) return NextResponse.json({error:{message:"Select an approved source for this workspace."}},{status:400});
    if (typeof body.query !== "string" || !body.query.trim() || body.query.length > 500) {
      return NextResponse.json({error:{message:"Provide a query of 1 to 500 characters."}},{status:400});
    }
    const rawType = body.criteria?.discoveryType ?? body.discoveryType;
    const parsedType = rawType !== undefined ? parseDiscoveryType(rawType) : null;
    if (rawType !== undefined && !parsedType) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Unknown discoveryType" } },
        { status: 400 }
      );
    }
    const discoveryType = parsedType ?? normalizeDiscoveryType(undefined);
    const criteria = { ...(body.criteria ?? {}), discoveryType, trigger: "manual" };
    const run = await prisma.researchRun.create({
      data: {
        tenantId: ctx.tenantId,
        sourceId: body.sourceId ?? null,
        query: body.query ?? null,
        discoveryType,
        criteria,
        status: "pending",
        createdById: ctx.userId,
      },
    });

    // Execute inline (synchronous) so runs show immediate results.
    const result = await executeResearchRun({
      tenantId: ctx.tenantId,
      runId: run.id,
      actorId: ctx.userId,
    });

    const fresh = await prisma.researchRun.findUnique({ where: { id: run.id } });
    return NextResponse.json({ run: fresh, result }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Research could not complete. Check the run history." } },
      { status: 500 }
    );
  }
}

export async function PATCH(req:Request) {
  const ctx=await getAuthContext();
  const denied=authorizeTenant(ctx,{module:"research",permission:"leads:write",activeSubscription:true});
  if (denied) return denied;
  const body=await req.json().catch(()=>null);
  if(!ctx.tenantId || typeof body?.id!=="string" || body.action!=="cancel") return NextResponse.json({error:"Invalid request"},{status:400});
  const changed=await prisma.researchRun.updateMany({where:{tenantId:ctx.tenantId,id:body.id,status:"pending"},
    data:{status:"cancelled",completedAt:new Date(),error:"Cancelled before execution."}});
  if(!changed.count) return NextResponse.json({error:"Run no longer pending"},{status:409});
  await recordAudit({tenantId:ctx.tenantId,actorId:ctx.userId,actorType:"user",category:"research",action:"research.cancelled",targetType:"research_run",targetId:body.id});
  return NextResponse.json({cancelled:true});
}
