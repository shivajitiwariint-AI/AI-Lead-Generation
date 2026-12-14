import { canonicalIndustry } from "@/lib/industry";
import { discoveryTemplates } from "@/lib/ai/industry-store";
export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { PlanLimitError, assertPlanCapacity, withTenantCapacityLock } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/activity";

const leadSchema = z.object({
  name: z.string().min(1, "Name is required"),
  attributes:z.record(z.string().min(1).max(100),z.string().trim().min(1).max(250)).optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  company: z.string().optional().nullable(),
  website: z.string().url().optional().nullable(),
  industry: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  requirement: z.string().optional().nullable(),
  status: z.string().optional(),
  sourceId: z.string().optional().nullable(),
  ownerId: z.string().optional().nullable(),
});

async function leadFields(tenantId:string){
  const company=await prisma.companyProfile.findUnique({where:{tenantId},select:{industry:true}});
  const industry=canonicalIndustry(company?.industry);
  const template=(await discoveryTemplates()).find(t=>t.enabled && t.industry===industry);
  return {scope:tenantId,industry,fields:template?.fields??[],version:template?.version};
}

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;
  if(req.nextUrl.searchParams.get("schema")==="lead") return NextResponse.json(await leadFields(ctx.tenantId!),{headers:{"Cache-Control":"no-store"}});

  const rl = await checkSharedRateLimit(
    [`leads-list:tenant:${ctx.tenantId ?? ctx.userId}`, `leads-list:user:${ctx.userId}`],
    120,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many requests — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const page = parseInt(searchParams.get("page") || "1", 10);
  const limit = Math.min(parseInt(searchParams.get("limit") || "20", 10), 100);
  const search = searchParams.get("search") || "";
  const status = searchParams.get("status") || "";
  const source = searchParams.get("source") || "";
  const dataOrigin = searchParams.get("dataOrigin") || "";
  const verificationStatus = searchParams.get("verificationStatus") || "";
  const discoveryType = searchParams.get("discoveryType") || "";
  const minRelevance = parseInt(searchParams.get("minRelevance") || "0", 10);
  const minQuality = parseInt(searchParams.get("minQuality") || "0", 10);
  const emailVerified = searchParams.get("emailVerified") === "true";
  const phoneVerified = searchParams.get("phoneVerified") === "true";
  const sort = searchParams.get("sort") || "recent"; // recent | relevance | quality | score

  const where: any = {
    tenantId: ctx.tenantId!,
  };
  if (minRelevance > 0) where.relevanceScore = { gte: minRelevance };
  if (minQuality > 0) where.dataQualityScore = { gte: minQuality };
  if (emailVerified) where.emailVerified = true;
  if (phoneVerified) where.phoneVerified = true;
  if (dataOrigin) where.dataOrigin = dataOrigin;
  if (verificationStatus) where.verificationStatus = verificationStatus;
  if (discoveryType) where.discoveryType = discoveryType;

  if (search) {
    // MySQL/TiDB string comparisons are case-insensitive with the default
    // collation, and Prisma's `mode` option is not supported by this connector.
    where.OR = [
      { name: { contains: search } },
      { email: { contains: search } },
      { company: { contains: search } },
    ];
  }
  if (status) where.status = status;
  if (source) {
    const srcLeads = await prisma.leadSource.findMany({
      where: { tenantId: ctx.tenantId!, sourceType: source },
      select: { leadId: true },
      distinct: ["leadId"],
    });
    where.id = { in: srcLeads.map((s) => s.leadId) };
  }

  const orderBy: any =
    sort === "relevance" ? { relevanceScore: "desc" } :
    sort === "quality" ? { dataQualityScore: "desc" } :
    sort === "score" ? { score: "desc" } :
    { createdAt: "desc" };

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.lead.count({ where }),
  ]);

  const leadSourceRows = leads.length
    ? await prisma.leadSource.findMany({
        where: { tenantId: ctx.tenantId!, leadId: { in: leads.map((l) => l.id) } },
      })
    : [];
  const sourceByLead = new Map(leadSourceRows.map((s) => [s.leadId, s.sourceType]));

  // Resolve owner display names (ownerId is a User id) — was showing bare "Assigned"
  const ownerIds = Array.from(new Set(leads.map((l) => l.ownerId).filter(Boolean) as string[]));
  const owners = ownerIds.length
    ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true, email: true } })
    : [];
  const ownerById = new Map(owners.map((u) => [u.id, u]));
  const data = leads.map((l) => {
    const owner = l.ownerId ? ownerById.get(l.ownerId) : null;
    return {
      ...l,
      sourceType: sourceByLead.get(l.id) ?? "manual",
      ownerName: owner?.name ?? owner?.email ?? null,
      ownerEmail: owner?.email ?? null,
    };
  });

  return NextResponse.json({
    data,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }

  if (!ctx.permissions.includes("leads:write") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: leads:write" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write", activeSubscription:true });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`leads-create:tenant:${ctx.tenantId}`, `leads-create:user:${ctx.userId}`],
    30,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many lead creations — slow down." } },
      { status: 429, headers: { "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": String(rl.resetAt) } }
    );
  }

  try {
    const body = await req.json();
    const data = leadSchema.parse(body);
    const scope=ctx.tenantId!;
    const invalid=()=>NextResponse.json({error:{message:"Invalid workspace, owner, source or lead fields. Reload before saving."}},{status:400});
    if(body.scope && body.scope!==scope) return invalid();
    if(data.ownerId && !await prisma.tenantUser.findFirst({where:{tenantId:scope,userId:data.ownerId,status:"ACTIVE"}})) return invalid();
    if(data.sourceId && !await prisma.researchSource.findFirst({where:{tenantId:scope,id:data.sourceId,approved:true,NOT:{sourceType:{startsWith:"discovery_"}}}})) return invalid();
    const schema=data.attributes?await leadFields(scope):null;
    if(schema && (body.scope!==scope||body.sellerIndustry!==schema.industry||body.version!==schema.version||
      Object.keys(data.attributes!).some(k=>!schema.fields.includes(k)))) return invalid();

    const lead = await withTenantCapacityLock(ctx.tenantId!, async (tx) => {
      await assertPlanCapacity(tx, ctx.tenantId!, "maxLeads");
      const saved=await tx.lead.create({
        data: {
          tenantId: ctx.tenantId!,
          name: data.name,
          email: data.email ?? null,
          phone: data.phone ?? null,
          company: data.company ?? null,
          website: data.website ?? null,
          industry: data.industry ?? null,
          location: data.location ?? null,
          requirement: data.requirement ?? null,
          status: data.status ?? "new",
          sourceId: data.sourceId ?? null,
          ownerId: data.ownerId ?? ctx.userId,
          dataOrigin: "manual",
          verificationStatus: "unverified",
          discoveryType: "manual_imported",
        },
      });
      if(schema && data.attributes && Object.keys(data.attributes).length){
        await tx.leadSource.create({data:{tenantId:scope,leadId:saved.id,sourceType:"manual",
          attribution:JSON.stringify({industry:schema.industry,version:schema.version,attributes:data.attributes})}});
      }
      return saved;
    });

    await prisma.leadActivity.create({
      data: {
        tenantId: ctx.tenantId!,
        leadId: lead.id,
        actorId: ctx.userId,
        activityType: "lead_created",
        payload: JSON.stringify({ source: "manual" }),
      },
    });

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.created",
      category: "lead",
      targetType: "lead",
      targetId: lead.id,
      metadata: { leadName: lead.name, email: lead.email, source: "manual" },
    });

    return NextResponse.json(lead, { status: 201 });
  } catch (error: any) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    logger.error("Create lead error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Failed to create lead" } },
      { status: 500 }
    );
  }
}
