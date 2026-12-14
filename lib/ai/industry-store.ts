import type { Prisma } from "@prisma/client";
import { canonicalIndustry } from "@/lib/industry";
import { prisma } from "@/lib/prisma";
import { industryDefaults, templateSchema } from "./discovery-strategy";

/** Neutral template naming - no product version is advertised in the UI. */
export const DISCOVERY_TEMPLATE_PREFIX = "Discovery defaults.";
const LEGACY_TEMPLATE_PREFIX = "Discovery v2.";

export function discoveryTemplateName(version: number): string {
  return DISCOVERY_TEMPLATE_PREFIX + version;
}

function templateNames(version: number): string[] {
  return [discoveryTemplateName(version), LEGACY_TEMPLATE_PREFIX + version];
}

export async function discoveryTemplates() {
  const defaults = industryDefaults();
  const byKey = new Map(defaults.map((t) => [t.industry, t]));
  const industries = await prisma.industry.findMany({
    select: { id: true, key: true, enabled: true, templateVersion: true },
  });
  const templates = await prisma.industryTemplate.findMany({
    where: { industryId: { in: industries.map((i) => i.id) }, name: { startsWith: "Discovery " } },
    orderBy: { createdAt: "desc" },
  });
  for (const industry of industries) {
    const key = canonicalIndustry(industry.key);
    if (industry.key !== key && industries.some((i) => i.key === key)) continue;
    const names = templateNames(industry.templateVersion);
    const record = templates.find(
      (t) => t.industryId === industry.id && names.includes(t.name),
    );
    const parsed = templateSchema.safeParse(record?.defaultQuestions);
    const value =
      parsed.success && canonicalIndustry(parsed.data.industry) === key ? parsed.data : byKey.get(key);
    if (value)
      byKey.set(key, {
        ...value,
        industry: key,
        enabled:
          industry.enabled &&
          (!record || (parsed.success && canonicalIndustry(parsed.data.industry) === key)),
        version: industry.templateVersion,
      });
  }
  return Array.from(byKey.values());
}

// Serialize concurrent initializations on the industry rows. Never update a template or tenant.
export async function initializeDiscoveryTemplates(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT id FROM Industry ORDER BY id FOR UPDATE`;
  const existing = await tx.industry.findMany();
  let created = 0;
  for (const template of industryDefaults()) {
    const industry =
      existing.find((i) => i.key === template.industry) ??
      existing.find((i) => canonicalIndustry(i.key) === template.industry) ??
      (await tx.industry.create({ data: { key: template.industry, name: template.name } }));
    const version = industry.templateVersion;
    const names = templateNames(version);
    if (await tx.industryTemplate.findFirst({ where: { industryId: industry.id, name: { in: names } } })) continue;
    await tx.industryTemplate.create({
      data: {
        industryId: industry.id,
        name: discoveryTemplateName(version),
        defaultQuestions: { ...template, version, enabled: industry.enabled },
        defaultFields: template.fields,
        scoringProfile: template.weights,
      },
    });
    created++;
  }
  return created;
}
