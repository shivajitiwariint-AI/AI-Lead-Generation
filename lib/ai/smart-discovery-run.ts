import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { evaluateEvidence, evidenceInput, planSearch, type Search, type Strategy } from "@/lib/ai/discovery-strategy";
import { runEvidenceExtraction } from "@/lib/ai/evidence-service";
import { validateHttpsUrl } from "@/lib/ai/safe-url";
import { loadInboundEvidence } from "@/lib/ai/inbound-evidence";
import {
  MAX_SMART_ENTRIES,
  applyExtractedFacts,
  assembleSmartResults,
  buildSmartSearch,
  draftFromFeedEntry,
  draftFromOvertureRecord,
  draftRow,
  needsGroundedExtraction,
  opportunitySources,
  type MarketScope,
  type OpportunityType,
  type SmartDraft,
  type SmartFeedEntry,
  type SmartInput,
  type SmartRecord,
  type SmartRejected,
} from "@/lib/ai/smart-discovery";
import {
  effectiveOvertureStatus,
  getOvertureJobForTenant,
  getOvertureResearchRun,
} from "@/lib/overture-jobs";
import type { IcpSearchMergeInput } from "@/lib/icp";

const asJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));

type RunStats = {
  pendingReview?: number;
  approvedQualified?: number;
  [key: string]: unknown;
};

/** Review counts are derived from the stored results, never a stale snapshot. */
function recountStats(results: Array<Record<string, unknown>>, previous: RunStats | undefined): RunStats {
  return {
    ...(previous ?? {}),
    pendingReview: results.filter((item) => item.reviewStatus === "pending").length,
    approvedQualified: results.filter(
      (item) => item.reviewStatus === "approved" || item.reviewStatus === "in_crm"
    ).length,
  };
}

function markResult(
  run: { criteria: unknown; results: unknown },
  id: string,
  reviewStatus: "approved" | "rejected"
): { results: Array<Record<string, unknown>>; criteria: Record<string, unknown> } {
  const results = Array.isArray(run.results) ? (run.results as Array<Record<string, unknown>>) : [];
  const nextResults = results.map((item) => (item.id === id ? { ...item, reviewStatus } : item));
  const criteria = (run.criteria ?? {}) as Record<string, unknown> & { smart?: { stats?: RunStats } };
  return {
    results: nextResults,
    criteria: {
      ...criteria,
      smart: {
        ...(criteria.smart ?? {}),
        stats: recountStats(nextResults, criteria.smart?.stats),
      },
    },
  };
}

export interface SmartFeedSource {
  id: string;
  name: string;
  url: string;
}

export interface SmartRunResult {
  runId: string;
  duplicateRequest: boolean;
  status: string;
  stats: ReturnType<typeof assembleSmartResults>["stats"];
  candidates: ReturnType<typeof assembleSmartResults>["candidates"];
  rejected: SmartRejected[];
  duplicates: Array<{ id: string; company: string; reason: string }>;
  warnings: string[];
}

/**
 * Execute a bounded Smart Discovery run: evaluate authorized feed entries plus
 * already-approved evidence and first-party enquiries with the existing
 * engine, create reviewable drafts (never approved), and persist the run.
 */
export async function runSmartDiscovery(params: {
  tenantId: string;
  actorId: string;
  profile: Strategy;
  icps: IcpSearchMergeInput[];
  input: SmartInput;
  entries: SmartFeedEntry[];
  feeds: SmartFeedSource[];
  planningSignals?: string[];
  marketScope?: MarketScope;
  opportunityTypes?: OpportunityType[];
  /** Async Overture job enqueued for this search (merged later, see below). */
  overtureJobId?: string | null;
  /** Bounded multi-location Overture jobs (max 3), first mirrors overtureJobId. */
  overtureJobIds?: string[];
  now?: Date;
}): Promise<SmartRunResult> {
  const { tenantId, actorId, profile, icps, input, feeds } = params;
  const now = params.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const warnings: string[] = [];

  const authorized = new Map(feeds.map((feed) => [feed.url, feed]));
  for (const entry of params.entries) {
    if (!authorized.has(entry.feedUrl)) {
      throw new Error("One or more entries come from a feed that is not authorized for this workspace.");
    }
  }
  const entries = params.entries.slice(0, MAX_SMART_ENTRIES);
  if (params.entries.length > MAX_SMART_ENTRIES) {
    warnings.push(`Only the first ${MAX_SMART_ENTRIES} feed entries were evaluated.`);
  }

  const search = buildSmartSearch(profile, icps, input, {
    planningSignals: params.planningSignals,
    marketScope: params.marketScope,
    sources: opportunitySources(params.opportunityTypes),
  });
  const plan = planSearch(profile, search);
  const idempotencyKey = createHash("sha256")
    .update(
      JSON.stringify({
        tenantId,
        icpIds: [...input.icpIds].sort(),
        location: input.location ?? "",
        limit: input.limit,
        marketScope: params.marketScope ?? "domestic",
        opportunityTypes: params.opportunityTypes ?? [],
        overtureJobId: params.overtureJobId ?? null,
        overtureJobIds: [...(params.overtureJobIds ?? [])].sort(),
        entries: entries.map((entry) => entry.url).sort(),
        feeds: feeds.map((feed) => feed.url).sort(),
      })
    )
    .digest("hex");

  const recent = await prisma.researchRun.findMany({
    where: {
      tenantId,
      discoveryType: "evidence_review",
      createdAt: { gte: new Date(now.getTime() - 2 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const duplicate = recent.find((run) => {
    const criteria = run.criteria as { smart?: { idempotencyKey?: string } } | null;
    return criteria?.smart?.idempotencyKey === idempotencyKey;
  });
  if (duplicate) {
    const criteria = duplicate.criteria as {
      smart?: {
        stats?: SmartRunResult["stats"];
        rejected?: SmartRejected[];
        duplicates?: SmartRunResult["duplicates"];
      };
    } | null;
    return {
      runId: duplicate.id,
      duplicateRequest: true,
      status: duplicate.status,
      stats:
        criteria?.smart?.stats ??
        ({ scanned: 0, relevant: 0, verified: 0, inferred: 0, rejected: 0, duplicates: 0, pendingReview: 0, approvedQualified: 0 } as SmartRunResult["stats"]),
      candidates: (duplicate.results as SmartRunResult["candidates"]) ?? [],
      rejected: criteria?.smart?.rejected ?? [],
      duplicates: criteria?.smart?.duplicates ?? [],
      warnings: ["An identical search was just completed; its saved result was reused instead of creating a duplicate run."],
    };
  }

  const [leads, evidenceRows] = await Promise.all([
    prisma.lead.findMany({ where: { tenantId }, select: { company: true, sourceUrl: true }, take: 5001 }),
    prisma.researchSource.findMany({
      where: { tenantId, sourceType: "discovery_evidence", approved: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 101,
      select: { id: true, config: true },
    }),
  ]);
  const overflow = leads.length > 5000;
  if (overflow) {
    const failed = await prisma.researchRun.create({
      data: {
        tenantId,
        discoveryType: "evidence_review",
        createdById: actorId,
        query: plan.queries[0],
        status: "failed",
        error: "CRM duplicate review exceeded 5,000 records. No drafts were created.",
        startedAt: now,
        completedAt: new Date(),
        criteria: asJson({
          search,
          version: profile.version,
          smart: { idempotencyKey, stats: { scanned: 0 } },
        }),
      },
    });
    return {
      runId: failed.id,
      duplicateRequest: false,
      status: failed.status,
      stats: { scanned: 0, relevant: 0, verified: 0, inferred: 0, rejected: 0, duplicates: 0, pendingReview: 0, approvedQualified: 0 },
      candidates: [],
      rejected: [],
      duplicates: [],
      warnings,
    };
  }

  const records: SmartRecord[] = [];
  const preRejected: SmartRejected[] = [];
  for (const entry of entries) {
    let url: string;
    try {
      url = validateHttpsUrl(entry.url).href;
    } catch {
      preRejected.push({
        title: entry.title.slice(0, 200),
        company: null,
        url: null,
        feedUrl: entry.feedUrl,
        reject: "unsafe source URL",
        reasons: ["The entry link is not a public HTTPS URL"],
      });
      continue;
    }
    const draft = draftFromFeedEntry({ ...entry, url });
    records.push({ id: randomUUID(), draft, row: draftRow(draft), feedUrl: entry.feedUrl });
  }

  // Stage 3: bounded grounded extraction for potentially relevant entries only.
  // Clearly irrelevant entries (product/industry/location/date mismatch) never
  // reach the local worker, and the deterministic result always remains.
  const ENRICH_MAX = 1;
  const ENRICH_BUDGET_MS = 20_000;
  const enrichStarted = Date.now();
  const pool = records
    .filter((record) => record.draft)
    .map((record) => ({
      record,
      evaluation: evaluateEvidence(record.row, profile, search, today),
    }))
    .filter(({ record, evaluation }) => needsGroundedExtraction(record.draft!, evaluation))
    .sort(
      (a, b) =>
        (b.evaluation.rankings[0]?.points ?? 0) - (a.evaluation.rankings[0]?.points ?? 0)
    )
    .slice(0, ENRICH_MAX);
  let enrichmentAttempts = 0;
  let aiCalls = 0;
  for (const item of pool) {
    if (Date.now() - enrichStarted > ENRICH_BUDGET_MS) break;
    if (!item.record.draft) continue;
    enrichmentAttempts++;
    const extraction = await runEvidenceExtraction({
      tenantId,
      text: [item.record.draft.title, item.record.draft.evidence].join("\n\n"),
      sourceUrl: item.record.draft.url,
      useLocalAi: true,
    });
    if (extraction.engine === "local_ai") aiCalls++;
    const applied = applyExtractedFacts(item.record.draft, extraction.data);
    const draft: SmartDraft = {
      ...applied.draft,
      extraction: extraction.engine,
      warnings: [
        ...(applied.draft.warnings ?? []),
        ...extraction.warnings,
        ...(extraction.aiNotice ? [extraction.aiNotice] : []),
      ],
    };
    item.record.draft = draft;
    item.record.row = draftRow(draft);
  }
  for (const source of evidenceRows) {
    const parsed = evidenceInput.safeParse(source.config);
    if (!parsed.success) continue;
    records.push({ id: source.id, draft: null, row: parsed.data, approvedEvidence: true });
  }
  const inbound = await loadInboundEvidence({
    tenantId,
    sources: plan.sources,
    search,
    overflow,
  });
  for (const record of inbound.records) {
    records.push({
      id: record.id,
      draft: null,
      row: record.row,
      existingLead: true,
    });
  }

  const assembled = assembleSmartResults({
    records,
    profile,
    search,
    leads,
    today,
  });
  const rejected = [...preRejected, ...assembled.rejected].slice(0, 200);
  const rejectedCounts: Record<string, number> = {};
  for (const item of rejected) {
    const key = item.reject ?? "other";
    rejectedCounts[key] = (rejectedCounts[key] ?? 0) + 1;
  }

  const runId = randomUUID();
  const drafts = assembled.candidates.filter(
    (candidate) => candidate.reviewStatus === "pending" && candidate.draft
  );
  const results = assembled.candidates.map((candidate) => ({
    ...candidate,
    runId,
  }));

  const criteria = {
    search,
    location: search.location,
    trigger: "manual",
    version: profile.version,
    diagnostics: {
      mode: search.mode,
      queries: plan.queries,
      industry: profile.industry,
      strategyVersion: profile.version,
      candidates: assembled.stats.scanned,
      qualified: assembled.stats.relevant,
      rejected: rejectedCounts,
      duplicates: assembled.duplicates,
      maxAccepted: plan.maxAccepted,
      providerCalls: feeds.length,
      aiCalls,
      tokens: 0,
      costINR: 0,
      billing: "No paid provider calls",
      checkedAt: now.toISOString(),
    },
    smart: {
      idempotencyKey,
      icpIds: icps.map((icp) => icp.id),
      icpVersions: icps.map((icp) => ({ id: icp.id, version: icp.version })),
      feeds: feeds.map((feed) => ({ id: feed.id, name: feed.name, url: feed.url })),
      sources: plan.sources,
      marketScope: params.marketScope ?? "domestic",
      opportunityTypes: params.opportunityTypes ?? [],
      ...(params.overtureJobId ? { overture: { jobId: params.overtureJobId } } : {}),
      ...((params.overtureJobIds?.length ?? 0) > 0
        ? { overtureJobs: params.overtureJobIds!.map((jobId) => ({ jobId })) }
        : {}),
      stats: assembled.stats,
      rejected,
      duplicates: assembled.duplicates,
      warnings,
      usage: {
        feedRequests: feeds.length,
        entriesScanned: entries.length,
        approvedEvidenceScanned: evidenceRows.length,
        firstPartyChecked: inbound.records.length + inbound.skipped,
        enrichmentAttempts,
        aiCalls,
        tokens: 0,
        costINR: 0,
      },
    },
  };

  await prisma.$transaction(async (tx) => {
    await tx.researchRun.create({
      data: {
        id: runId,
        tenantId,
        discoveryType: "evidence_review",
        createdById: actorId,
        query: plan.queries[0],
        status: assembled.candidates.length ? "completed" : "no_matches",
        startedAt: now,
        completedAt: new Date(),
        foundCount: assembled.stats.scanned,
        createdCount: 0,
        criteria: asJson(criteria),
        results: asJson(results),
      },
    });
    for (const draft of drafts) {
      const config = {
        ...(draft.draft as SmartDraft),
        feedUrl: draft.feedUrl,
        runId,
        reviewStatus: "pending",
        authorized: false,
        extractedAt: now.toISOString(),
      };
      await tx.researchSource.create({
        data: {
          id: draft.id,
          tenantId,
          name: (draft.draft?.company ?? draft.title).slice(0, 200),
          sourceType: "discovery_evidence_draft",
          url: draft.url,
          approved: false,
          config: asJson(config),
        },
      });
    }
  });

  return {
    runId,
    duplicateRequest: false,
    status: assembled.candidates.length ? "completed" : "no_matches",
    stats: assembled.stats,
    candidates: assembled.candidates,
    rejected,
    duplicates: assembled.duplicates,
    warnings,
  };
}

export type MergeOvertureResult =
  | {
      ok: true;
      alreadyMerged: boolean;
      added: number;
      rejected: number;
      duplicates: number;
      records: number;
      datasetRelease: string | null;
      attribution: string | null;
      warnings: string[];
    }
  | { ok: false; status: number; message: string };

function deterministicOvertureCandidateId(runId: string, sourceRecordId: string, name: string): string {
  const hex = createHash("sha256").update(`${runId}:${sourceRecordId || name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Merge a completed overture.places ResearchRun into an existing Smart run.
 *
 * The Overture records are normalized to reviewable drafts (kind business,
 * never explicit), evaluated with the SAME profile/search stored on the run,
 * deduplicated against CRM leads and the run's existing candidates, and
 * appended as pending-review candidates. Nothing enters CRM, nothing is
 * approved. Re-merging the same job into the same run is a no-op.
 */
export async function mergeOvertureIntoSmartRun(params: {
  tenantId: string;
  actorId: string;
  runId: string;
  overtureJobId: string;
  profile: Strategy;
}): Promise<MergeOvertureResult> {
  const { tenantId, runId, overtureJobId, profile } = params;
  const run = await prisma.researchRun.findFirst({
    where: { tenantId, id: runId, discoveryType: "evidence_review" },
  });
  const criteria = (run?.criteria ?? {}) as Record<string, any>;
  const smart = criteria.smart as Record<string, any> | undefined;
  if (!run || !smart) return { ok: false, status: 404, message: "Discovery run not found." };
  if (criteria.version !== profile.version) {
    return { ok: false, status: 409, message: "The approved discovery profile changed. Search again." };
  }
  const alreadyEntry =
    (Array.isArray(smart.overtureJobs) ? smart.overtureJobs : []).find(
      (entry: any) => entry?.jobId === overtureJobId
    ) ?? (smart.overture?.jobId === overtureJobId ? smart.overture : null);
  if (alreadyEntry?.mergedAt) {
    return {
      ok: true,
      alreadyMerged: true,
      added: Number(alreadyEntry.candidates ?? 0),
      rejected: Number(alreadyEntry.rejected ?? 0),
      duplicates: Number(alreadyEntry.duplicates ?? 0),
      records: Number(alreadyEntry.records ?? 0),
      datasetRelease: alreadyEntry.datasetRelease ?? null,
      attribution: alreadyEntry.attribution ?? null,
      warnings: [],
    };
  }

  const job = await getOvertureJobForTenant(tenantId, overtureJobId);
  if (!job) return { ok: false, status: 404, message: "Overture job not found." };
  const effective = effectiveOvertureStatus(job);
  if (job.status !== "completed") {
    return {
      ok: false,
      status: 409,
      message: `Overture job is ${effective}; directory results are available only after the local worker completes it.`,
    };
  }
  const overtureRun = await getOvertureResearchRun(tenantId, overtureJobId);
  if (!overtureRun) {
    return { ok: false, status: 409, message: "Completed Overture job has no ResearchRun yet. Retry in a moment." };
  }
  const search = criteria.search as Search | undefined;
  if (!search || typeof search !== "object") {
    return { ok: false, status: 409, message: "Discovery run search is unavailable. Search again." };
  }

  const rawRecords = Array.isArray(overtureRun.results) ? overtureRun.results : [];
  const preRejected: SmartRejected[] = [];
  const records: SmartRecord[] = [];
  for (const raw of rawRecords.slice(0, 20)) {
    const normalized = draftFromOvertureRecord(raw, {
      overtureJobId: job.id,
      overtureRunId: overtureRun.id,
    });
    if (!normalized) {
      preRejected.push({
        title: "Overture record without a business name",
        company: null,
        url: null,
        reject: "missing organization",
        reasons: ["The directory record has no business name and was skipped"],
      });
      continue;
    }
    records.push({
      id: deterministicOvertureCandidateId(runId, normalized.sourceRecordId, normalized.draft.company ?? ""),
      draft: normalized.draft,
      row: draftRow(normalized.draft),
    });
  }

  const [leads, existingResults] = await Promise.all([
    prisma.lead.findMany({ where: { tenantId }, select: { company: true, sourceUrl: true }, take: 5001 }),
    Promise.resolve(Array.isArray(run.results) ? (run.results as Array<Record<string, any>>) : []),
  ]);
  if (leads.length > 5000) {
    return { ok: false, status: 409, message: "CRM duplicate review exceeded 5,000 records. No Overture results were merged." };
  }
  // Existing candidates (including rejected-after-review ones) act as
  // pseudo-leads so a directory record never resurrects or duplicates them.
  const pseudoLeads = existingResults.map((item) => ({
    company: typeof item.company === "string" ? item.company : null,
    sourceUrl: typeof item.url === "string" ? item.url : null,
  }));
  const today = new Date().toISOString().slice(0, 10);
  // Bounded grounded enrichment (mirrors runSmartDiscovery stage 3): at most
  // one promising entry, 20s budget; deterministic facts always remain and
  // a worker failure never blocks the merge.
  let enrichmentAiCalls = 0;
  const enrichmentWarnings: string[] = [];
  const enrichStarted = Date.now();
  const enrichPool = records
    .filter((record) => record.draft)
    .map((record) => ({
      record,
      evaluation: evaluateEvidence(record.row, profile, search, today),
    }))
    .filter(({ record, evaluation }) => needsGroundedExtraction(record.draft!, evaluation))
    .sort(
      (a, b) =>
        (b.evaluation.rankings[0]?.points ?? 0) - (a.evaluation.rankings[0]?.points ?? 0)
    )
    .slice(0, 1);
  for (const item of enrichPool) {
    if (Date.now() - enrichStarted > 20_000) break;
    if (!item.record.draft) continue;
    const extraction = await runEvidenceExtraction({
      tenantId,
      text: [item.record.draft.title, item.record.draft.evidence].join("\n\n"),
      sourceUrl: item.record.draft.url || undefined,
      useLocalAi: true,
    });
    if (extraction.engine === "local_ai") enrichmentAiCalls++;
    const applied = applyExtractedFacts(item.record.draft, extraction.data);
    const enrichedDraft: SmartDraft = {
      ...applied.draft,
      extraction: extraction.engine,
      warnings: [
        ...(applied.draft.warnings ?? []),
        ...extraction.warnings,
        ...(extraction.aiNotice ? [extraction.aiNotice] : []),
      ],
    };
    item.record.draft = enrichedDraft;
    item.record.row = draftRow(enrichedDraft);
    enrichmentWarnings.push(...extraction.warnings);
  }
  const assembled = assembleSmartResults({
    records,
    profile,
    search,
    leads: [...leads, ...pseudoLeads],
    today,
  });
  const overtureCriteria = (overtureRun.criteria ?? {}) as Record<string, any>;
  const datasetRelease =
    (typeof overtureCriteria?.meta?.release === "string" ? overtureCriteria.meta.release : null) ??
    records[0]?.draft?.sourceMeta?.datasetRelease ??
    null;
  const attribution = records[0]?.draft?.sourceMeta?.attribution ?? "Overture Maps Foundation - Places";
  const warnings: string[] = [];
  if (preRejected.length) warnings.push(`${preRejected.length} Overture record(s) were skipped (no business name).`);
  warnings.push(...enrichmentWarnings);
  const now = new Date();

  const outcome = await prisma.$transaction(async (tx) => {
    const fresh = await tx.researchRun.findFirst({
      where: { tenantId, id: runId, discoveryType: "evidence_review" },
    });
    if (!fresh) return { merged: false as const };
    const freshCriteria = (fresh.criteria ?? {}) as Record<string, any>;
    const freshSmart = freshCriteria.smart as Record<string, any>;
    if (
      (freshSmart?.overture?.jobId === overtureJobId && freshSmart?.overture?.mergedAt) ||
      (Array.isArray(freshSmart?.overtureJobs) &&
        freshSmart.overtureJobs.some((e: any) => e?.jobId === overtureJobId && e?.mergedAt))
    ) {
      return { merged: true as const, already: true as const };
    }
    const freshResults = Array.isArray(fresh.results) ? (fresh.results as Array<Record<string, any>>) : [];
    const existingIds = new Set(freshResults.map((item) => String(item.id)));
    const newCandidates = assembled.candidates.filter((candidate) => !existingIds.has(candidate.id));
    const mergedResults = [
      ...freshResults,
      ...newCandidates.map((candidate) => ({ ...candidate, runId })),
    ];
    const mergedRejected = [...(freshSmart.rejected ?? []), ...preRejected, ...assembled.rejected].slice(0, 300);
    const rejectedCounts: Record<string, number> = {};
    for (const item of mergedRejected) {
      const key = (item as SmartRejected).reject ?? "other";
      rejectedCounts[key] = (rejectedCounts[key] ?? 0) + 1;
    }
    const prevStats = (freshSmart.stats ?? {}) as Record<string, number>;
    const stats = {
      scanned: Number(prevStats.scanned ?? 0) + rawRecords.length,
      relevant: Number(prevStats.relevant ?? 0) + newCandidates.length,
      verified: Number(prevStats.verified ?? 0),
      inferred: Number(prevStats.inferred ?? 0) + newCandidates.length,
      rejected: Number(prevStats.rejected ?? 0) + assembled.rejected.length + preRejected.length,
      duplicates: Number(prevStats.duplicates ?? 0) + assembled.duplicates.length,
      pendingReview: mergedResults.filter((item) => item.reviewStatus === "pending").length,
      approvedQualified: mergedResults.filter(
        (item) => item.reviewStatus === "approved" || item.reviewStatus === "in_crm"
      ).length,
    };
    const mergedEntry = {
      jobId: overtureJobId,
      researchRunId: overtureRun.id,
      mergedAt: now.toISOString(),
      records: rawRecords.length,
      candidates: newCandidates.length,
      rejected: assembled.rejected.length + preRejected.length,
      duplicates: assembled.duplicates.length,
      datasetRelease,
      attribution,
    };
    const priorJobs: Array<Record<string, any>> = Array.isArray(freshSmart.overtureJobs) && freshSmart.overtureJobs.length
      ? freshSmart.overtureJobs
      : freshSmart.overture?.jobId
        ? [{ jobId: freshSmart.overture.jobId }]
        : [];
    const overtureJobsList = priorJobs.some((e) => e.jobId === overtureJobId)
      ? priorJobs.map((e) => (e.jobId === overtureJobId ? { ...e, ...mergedEntry } : e))
      : [...priorJobs, mergedEntry];
    const nextCriteria = {
      ...freshCriteria,
      diagnostics: { ...(freshCriteria.diagnostics ?? {}), rejected: rejectedCounts },
      smart: {
        ...freshSmart,
        stats,
        rejected: mergedRejected,
        duplicates: [...(freshSmart.duplicates ?? []), ...assembled.duplicates].slice(0, 200),
        usage: {
          ...(freshSmart.usage ?? {}),
          overtureRecords: rawRecords.length,
          overtureCandidates: newCandidates.length,
          aiCalls: Number((freshSmart.usage as any)?.aiCalls ?? 0) + enrichmentAiCalls,
          enrichmentAttempts: enrichPool.length,
        },
        overture: overtureJobsList[0] ?? mergedEntry,
        overtureJobs: overtureJobsList,
      },
    };
    await tx.researchRun.update({
      where: { id: runId },
      data: {
        results: asJson(mergedResults),
        criteria: asJson(nextCriteria),
        foundCount: stats.scanned,
        ...(fresh.status === "no_matches" && newCandidates.length ? { status: "completed" } : {}),
      },
    });
    const pendingDrafts = newCandidates.filter(
      (candidate) => candidate.reviewStatus === "pending" && candidate.draft
    );
    if (pendingDrafts.length) {
      const existingDrafts = await tx.researchSource.findMany({
        where: { tenantId, id: { in: pendingDrafts.map((d) => d.id) } },
        select: { id: true },
      });
      const existingDraftIds = new Set(existingDrafts.map((d) => d.id));
      for (const draft of pendingDrafts) {
        if (existingDraftIds.has(draft.id)) continue;
        await tx.researchSource.create({
          data: {
            id: draft.id,
            tenantId,
            name: (draft.draft?.company ?? draft.title).slice(0, 200),
            sourceType: "discovery_evidence_draft",
            url: draft.url,
            approved: false,
            config: asJson({
              ...(draft.draft as SmartDraft),
              runId,
              reviewStatus: "pending",
              authorized: false,
              extractedAt: now.toISOString(),
            }),
          },
        });
      }
    }
    return { merged: true as const, already: false as const, added: newCandidates.length };
    // Generous bounds: creating up to 20 draft rows over TiDB can exceed the
    // 5s default interactive-transaction timeout under load.
  }, { timeout: 30_000, maxWait: 10_000 });
  if (!outcome.merged) return { ok: false, status: 404, message: "Discovery run not found." };
  if (outcome.already) {
    return {
      ok: true,
      alreadyMerged: true,
      added: 0,
      rejected: assembled.rejected.length + preRejected.length,
      duplicates: assembled.duplicates.length,
      records: rawRecords.length,
      datasetRelease,
      attribution,
      warnings,
    };
  }
  return {
    ok: true,
    alreadyMerged: false,
    added: outcome.added,
    rejected: assembled.rejected.length + preRejected.length,
    duplicates: assembled.duplicates.length,
    records: rawRecords.length,
    datasetRelease,
    attribution,
    warnings,
  };
}

/** Approve one draft into reviewed evidence. Authorization is explicit. */
export async function approveSmartEvidence(params: {
  tenantId: string;
  actorId: string;
  runId: string;
  draftId: string;
  values: Record<string, unknown>;
  profileVersion: string;
}): Promise<{ ok: true; evidenceId: string } | { ok: false; status: number; message: string; fields?: Array<{ path: string; message: string }> }> {
  const { tenantId, actorId, runId, draftId, values, profileVersion } = params;
  const run = await prisma.researchRun.findFirst({
    where: { tenantId, id: runId, discoveryType: "evidence_review" },
  });
  if (!run) return { ok: false, status: 409, message: "Run unavailable. Search again." };
  const source = await prisma.researchSource.findFirst({
    where: { tenantId, id: draftId, sourceType: "discovery_evidence_draft", approved: false },
  });
  const draft = source?.config as (SmartDraft & { runId?: string; feedUrl?: string }) | null;
  if (!source || draft?.runId !== runId) {
    return { ok: false, status: 409, message: "Draft unavailable or already reviewed." };
  }
  const merged = {
    company: draft.company ?? "",
    title: draft.title,
    location: draft.location ?? "",
    industry: draft.industry ?? "",
    url: draft.url,
    evidence: draft.evidence,
    kind: draft.kind,
    published: draft.published,
    deadline: draft.deadline,
    budget: draft.budget,
    eligibility: draft.eligibility,
    quantity: draft.quantity,
    contactChannel: draft.contactChannel,
    explicit: draft.explicit,
    withdrawn: draft.withdrawn,
    attributes: {},
    authorized: true,
    ...Object.fromEntries(
      Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== "")
    ),
  };
  const parsed = evidenceInput.safeParse(merged);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      message: "Complete the required source-backed fields before approving.",
      fields: parsed.error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join(".") || "form",
        message: issue.message,
      })),
    };
  }
  await prisma.$transaction(async (tx) => {
    const marked = markResult(run, source.id, "approved");
    await tx.researchSource.update({
      where: { id: source.id },
      data: {
        sourceType: "discovery_evidence",
        approved: true,
        name: parsed.data.company,
        url: parsed.data.url,
        config: asJson({
          ...parsed.data,
          reviewedBy: actorId,
          reviewedAt: new Date().toISOString(),
          runId,
          feedUrl: draft.feedUrl ?? null,
          version: profileVersion,
        }),
      },
    });
    await tx.researchRun.update({
      where: { id: run.id },
      data: {
        results: asJson(marked.results),
        criteria: asJson(marked.criteria),
      },
    });
  });
  return { ok: true, evidenceId: source.id };
}

/** Reject one draft, keeping the decision and reason for audit. */
export async function rejectSmartEvidence(params: {
  tenantId: string;
  actorId: string;
  runId: string;
  draftId: string;
  note?: string;
}): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const { tenantId, actorId, runId, draftId, note } = params;
  const run = await prisma.researchRun.findFirst({
    where: { tenantId, id: runId, discoveryType: "evidence_review" },
  });
  const source = await prisma.researchSource.findFirst({
    where: { tenantId, id: draftId, sourceType: "discovery_evidence_draft", approved: false },
  });
  const draft = source?.config as (SmartDraft & { runId?: string }) | null;
  if (!run || !source || draft?.runId !== runId) {
    return { ok: false, status: 409, message: "Draft unavailable or already reviewed." };
  }
  await prisma.$transaction(async (tx) => {
    const marked = markResult(run, source.id, "rejected");
    await tx.researchSource.update({
      where: { id: source.id },
      data: {
        config: asJson({
          ...(source.config as Record<string, unknown>),
          reviewStatus: "rejected",
          rejectedBy: actorId,
          rejectedAt: new Date().toISOString(),
          rejectionNote: note ?? null,
        }),
      },
    });
    await tx.researchRun.update({
      where: { id: run.id },
      data: {
        results: asJson(marked.results),
        criteria: asJson(marked.criteria),
      },
    });
  });
  return { ok: true };
}

export type { Search };
