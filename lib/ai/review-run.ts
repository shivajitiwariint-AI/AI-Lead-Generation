import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { evidenceInput, planSearch, type Search, type Strategy } from "./discovery-strategy";
import { searchEvidence, type EvidenceRecord } from "./evidence-search";
import { loadInboundEvidence } from "./inbound-evidence";

export async function runReview(
  tenantId: string,
  actorId: string | null,
  profile: Strategy,
  search: Search,
  options: { campaignVersion?: string; scheduled?: boolean } = {},
) {
  const startedAt = new Date();
  const plan = planSearch(profile, search);
  const [sources, existing] = await Promise.all([
    prisma.researchSource.findMany({
      where: { tenantId, sourceType: "discovery_evidence", approved: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 101,
      select: { id: true, config: true },
    }),
    prisma.lead.findMany({ where: { tenantId }, select: { company: true, sourceUrl: true }, take: 5001 }),
  ]);
  const overflow = existing.length > 5000;
  const { records: live, skipped } = await loadInboundEvidence({
    tenantId,
    sources: plan.sources,
    search,
    overflow,
  });
  const result = searchEvidence(
    profile,
    search,
    overflow ? [] : [...live,...sources.map((s) => ({ id: s.id, row: evidenceInput.parse(s.config) }))],
    existing,
  );
  const criteria = {
    search,
    location: search.location,
    trigger: options.scheduled ? "scheduler" : "manual",
    campaignVersion: options.campaignVersion,
    version: profile.version,
    diagnostics: {...result.diagnostics,firstPartyChecked:live.length+skipped,missingIdentityOrLocation:skipped},
  };
  return prisma.researchRun.create({
    data: {
      tenantId,
      discoveryType: "evidence_review",
      createdById: actorId,
      query: plan.queries[0],
      status: overflow ? "failed" : result.status,
      error: overflow
        ? "CRM duplicate review exceeded 5,000 records. No leads were created."
        : result.reason,
      startedAt,
      completedAt: new Date(),
      foundCount: result.diagnostics.candidates,
      criteria: JSON.parse(JSON.stringify(criteria)) as Prisma.InputJsonValue,
      results: JSON.parse(JSON.stringify(result.matches)) as Prisma.InputJsonValue,
    },
  });
}
