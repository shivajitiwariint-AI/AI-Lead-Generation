import { canonicalIndustry } from "@/lib/industry";
import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { discoveryTemplateName, discoveryTemplates, initializeDiscoveryTemplates } from "@/lib/ai/industry-store";
import { templateSchema } from "@/lib/ai/discovery-strategy";

export const dynamic = "force-dynamic";
const denied = () => NextResponse.json({ error: "Super Admin required" }, { status: 403 });
export async function GET() {
  if (!(await getAuthContext()).isSuperAdmin) return denied();
  return NextResponse.json(await discoveryTemplates());
}
export async function POST() {
  const ctx = await getAuthContext();
  if (!ctx.isSuperAdmin) return denied();
  // The explicit `SELECT ... FOR UPDATE` inside the transaction serializes
  // concurrent initializations; passing isolation-level options to
  // $transaction fails on the deployed Prisma engine, so don't.
  const created = await prisma.$transaction(initializeDiscoveryTemplates);
  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    category: "config",
    action: "industry.templates_initialized",
    targetType: "industry",
    metadata: { created },
  });
  return NextResponse.json({ created });
}
export async function PUT(req: Request) {
  const ctx = await getAuthContext();
  if (!ctx.isSuperAdmin) return denied();
  const input = templateSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid template" }, { status: 400 });
  const { industry: key, version, name, enabled } = input.data;
  if (key !== canonicalIndustry(key))
    return NextResponse.json({ error: "Use the canonical industry code." }, { status: 400 });
  try {
    const saved = await prisma.$transaction(async (tx) => {
      const all = await tx.industry.findMany();
      const current = all.find((i) => i.key === key) ?? all.find((i) => canonicalIndustry(i.key) === key);
      if (current && current.templateVersion !== version) throw new Error();
      const templateVersion = version + 1;
      const industry = current
        ? await tx.industry.update({
            where: { id: current.id, templateVersion: version },
            data: { name, enabled, templateVersion },
          })
        : await tx.industry.create({ data: { name, key, enabled, templateVersion } });
      await tx.industryTemplate.create({
        data: {
          industryId: industry.id,
          name: discoveryTemplateName(templateVersion),
          defaultQuestions: { ...input.data, version: templateVersion },
          defaultFields: input.data.fields,
          scoringProfile: input.data.weights,
        },
      });
      return industry;
    });
    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      category: "config",
      action: "industry.version_saved",
      targetType: "industry",
      targetId: saved.id,
      metadata: { version: saved.templateVersion },
    });
    return NextResponse.json(saved);
  } catch {
    return NextResponse.json(
      { error: "Could not save this version. Reload before retrying." },
      { status: 409 },
    );
  }
}
