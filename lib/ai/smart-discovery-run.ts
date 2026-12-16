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
  applyWebsiteObservation,
  assembleSmartResults,
  buildSmartSearch,
  draftFromFeedEntry,
  draftFromOvertureRecord,
  draftRow,
  excludesGovernmentSources,
  needsGroundedExtraction,
  opportunitySources,
  preliminaryEligibleForWebsite,
  savedResultReusable,
  tenderFeedKind,
  websiteObservationSummary,
  websiteProblemSignals,
  type MarketScope,
  type OpportunityType,
  type SmartCandidate,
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
import { enqueueWebsiteJob, getWebsiteResearchRun } from "@/lib/website-jobs";
import type { IcpSearchMergeInput } from "@/lib/icp";

const asJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));

/**
 * Bump when the qualification pipeline changes (e.g. website-intelligence
 * before final scoring) so that identical-search dedup does not reuse results
 * produced by an older pipeline version. Raw retrieval caching is unaffected;
 * only the final qualification result is invalidated.
 */
const PIPELINE_VERSION = 2;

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
  /** When true, bypasses the identical-search dedup and reprocesses through the
   * current qualification pipeline (intentional Retry). Raw retrieval caching
   * is unchanged - the Overture job is reused, not re-requested - and final
   * results are deduplicated against existing candidates so no duplicate
   * leads are created. */
  retry?: boolean;
}): Promise<SmartRunResult> {
  const { tenantId, actorId, profile, icps, input, feeds, retry: forceRetry } = params;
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
        pipelineVersion: PIPELINE_VERSION,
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
  // Intentional Retry bypasses dedup so the search is reprocessed through the
  // current qualification pipeline. A saved result is also considered stale
  // (and reprocessed) when it failed or carries no usable qualification stats -
  // e.g. it was produced before the website-intelligence stage existed, or it
  // is a failed run whose fallback stats are scanned: 0 - so stale results are
  // never silently served in place of a fresh pipeline run.
  if (duplicate && savedResultReusable(duplicate, forceRetry === true)) {
    const statsOnDuplicate = (duplicate.criteria as { smart?: { stats?: SmartRunResult["stats"] } })?.smart
      ?.stats as SmartRunResult["stats"];
    return {
      runId: duplicate.id,
      duplicateRequest: true,
      status: duplicate.status,
      stats: statsOnDuplicate,
      candidates: (duplicate.results as SmartRunResult["candidates"]) ?? [],
      rejected: (duplicate.criteria as { smart?: { rejected?: SmartRejected[] } })?.smart?.rejected ?? [],
      duplicates: (duplicate.criteria as { smart?: { duplicates?: SmartRunResult["duplicates"] } })?.smart
        ?.duplicates ?? [],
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

  // Opportunity-type source filter: feed entries whose kind is outside the
  // selected opportunity types (e.g. government tenders in a Direct-only
  // search) never enter evaluation. Tender-feed origin is checked as well as
  // entry wording, because tender titles often classify as plain requests.
  // They stay visible in the rejected list with an accurate source-disabled
  // reason; approved evidence and inbound records added below are unaffected.
  const permittedKinds = opportunitySources(params.opportunityTypes);
  if (permittedKinds) {
    const govExcluded = excludesGovernmentSources(permittedKinds);
    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i];
      if (!rec.draft) continue;
      const tenderOrigin = govExcluded ? tenderFeedKind(rec.feedUrl) : null;
      if (!permittedKinds.includes(rec.draft.kind) || tenderOrigin) {
        preRejected.push({
          title: rec.draft.title,
          company: rec.draft.company,
          url: rec.draft.url || null,
          feedUrl: rec.feedUrl,
          reject: "source disabled",
          reasons: [
            tenderOrigin
              ? "Excluded by your opportunity-type selection: this government tender feed is outside the selected types"
              : `Excluded by your opportunity-type selection: ${rec.draft.kind} records are outside the selected types`,
          ],
          extraction: rec.draft.extraction,
        });
        records.splice(i, 1);
      }
    }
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
      /** "website_pending" while bounded Lighthouse jobs are still running. */
      stage?: "website_pending";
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

/** Persist website-stage state on this job's overture entry (criteria.smart.overtureJobs). */
async function persistOvertureWebsiteStage(
  runId: string,
  overtureJobId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const fresh = await prisma.researchRun.findUnique({ where: { id: runId }, select: { criteria: true } });
  if (!fresh) return;
  const fc = (fresh.criteria ?? {}) as Record<string, any>;
  const fs2 = (fc.smart ?? {}) as Record<string, any>;
  const list: Array<Record<string, any>> =
    Array.isArray(fs2.overtureJobs) && fs2.overtureJobs.length
      ? fs2.overtureJobs.map((e: any) => ({ ...e }))
      : fs2.overture?.jobId
        ? [{ jobId: fs2.overture.jobId }]
        : [];
  const idx = list.findIndex((e) => e.jobId === overtureJobId);
  const entry = { ...(list[idx] ?? { jobId: overtureJobId }), ...fields };
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  fs2.overtureJobs = list;
  fs2.overture = list[0];
  await prisma.researchRun.update({
    where: { id: runId },
    data: { criteria: asJson({ ...fc, smart: fs2 }) },
  });
}

/**
 * Merge a completed overture.places ResearchRun into an existing Smart run.
 *
 * The Overture records are normalized to reviewable drafts (kind business,
 * never explicit), evaluated with the SAME profile/search stored on the run,
 * deduplicated against CRM leads and the run's existing candidates, and
 * appended as pending-review candidates. Nothing enters CRM, nothing is
 * approved. Re-merging the same job is a no-op only once its website stage is
 * complete; an incomplete or pre-website-intelligence merge is resumed and
 * its existing candidates are re-qualified in place (never duplicated).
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
  // A merge is final only when the website stage is complete. An older merged
  // job whose websiteStage was never recorded (pre website-intelligence) or
  // is still pending resumes the website stage below instead of being a hard
  // no-op, so eligible Lighthouse jobs can still execute before final scoring.
  if (alreadyEntry?.mergedAt && alreadyEntry.websiteStage === "done") {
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
  // Website intelligence BEFORE final scoring: preliminary screening (hard
  // filters only) -> bounded Lighthouse jobs for up to 5 eligible HTTPS
  // candidates -> factual observations attached for human review (never into
 // the scoring text) -> grounded enrichment ->
  // final assembly at the approved threshold. The merge endpoint is called
  // repeatedly by the UI poll; this stage returns "website_pending" while
  // local jobs run (10-minute stage bound, then proceeds with what returned).
  const preliminaryById = new Map<string, number>();
  {
    const preliminaries = records.map((record) => ({
      record,
      evaluation: evaluateEvidence(record.row, profile, search, today),
    }));
    for (const { record, evaluation } of preliminaries) {
      preliminaryById.set(record.id, evaluation.score);
    }
    const stageEntry: any = alreadyEntry ?? {};
    const pendingResult = (message: string): MergeOvertureResult => ({
      ok: true,
      alreadyMerged: false,
      stage: "website_pending",
      added: 0,
      rejected: 0,
      duplicates: 0,
      records: rawRecords.length,
      datasetRelease:
        (typeof (overtureRun.criteria as any)?.meta?.release === "string"
          ? (overtureRun.criteria as any).meta.release
          : null) ?? records[0]?.draft?.sourceMeta?.datasetRelease ?? null,
      attribution: records[0]?.draft?.sourceMeta?.attribution ?? "Overture Maps Foundation - Places",
      warnings: [message],
    });
    if (!stageEntry.websiteStage) {
      const eligible = preliminaries
        .filter(({ record, evaluation }) =>
          preliminaryEligibleForWebsite(evaluation, record.draft?.url)
        )
        .slice(0, 5);
      const websiteJobs: Array<{ recordId: string; jobId: string; url: string }> = [];
      for (const { record } of eligible) {
        try {
          const { job: wjob } = await enqueueWebsiteJob({
            tenantId,
            actorId: params.actorId,
            url: record.draft!.url,
            timeoutMs: 90000,
          });
          websiteJobs.push({ recordId: record.id, jobId: wjob.id, url: record.draft!.url });
        } catch {
          /* quota/config: record proceeds without website evidence */
        }
      }
      await persistOvertureWebsiteStage(runId, overtureJobId, {
        websiteStage: websiteJobs.length ? "pending" : "done",
        websiteJobs,
        websiteStartedAt: new Date().toISOString(),
      });
      if (websiteJobs.length) {
        return pendingResult(
          "Website analysis queued for eligible prospects; final scoring follows once local observations return."
        );
      }
    } else if (stageEntry.websiteStage === "pending") {
      const stagedJobs: Array<{ recordId: string; jobId: string; url: string }> =
        Array.isArray(stageEntry.websiteJobs) ? stageEntry.websiteJobs : [];
      const jobRows = stagedJobs.length
        ? await prisma.automationJob.findMany({
            where: { id: { in: stagedJobs.map((j) => j.jobId) }, tenantId },
            select: { id: true, status: true },
          })
        : [];
      const statusById = new Map(jobRows.map((j) => [j.id, j.status]));
      const allTerminal = stagedJobs.every((j) =>
        ["completed", "failed", "cancelled", "dead_letter"].includes(statusById.get(j.jobId) ?? "pending")
      );
      const startedAtMs = Date.parse(stageEntry.websiteStartedAt ?? "");
      // 12-minute stage bound: up to 5 serial local Lighthouse jobs (≈2 min
      // each) must fit; if a job stalls past the bound the merge proceeds
      // with the observations that returned.
      const stageExpired = Number.isFinite(startedAtMs) && Date.now() - startedAtMs > 12 * 60_000;
      if (!allTerminal && !stageExpired) {
        return pendingResult("Website analysis still running on the local worker.");
      }
      for (const staged of stagedJobs) {
        if (statusById.get(staged.jobId) !== "completed") continue;
        const wrun = await getWebsiteResearchRun(tenantId, staged.jobId);
        const result = Array.isArray(wrun?.results) ? wrun.results[0] : null;
        const summary = websiteObservationSummary(result);
        if (!summary) continue;
        const record = records.find((r) => r.id === staged.recordId);
        if (!record?.draft) continue;
        // Observation is attached for human review only: it never enters the
        // evidence text, so an audit cannot manufacture relevance/product
        // points (Task 3). The final score below is recomputed from the real
        // evidence after grounded enrichment.
        record.draft = applyWebsiteObservation(
          record.draft,
          summary,
          preliminaryById.get(record.id) ?? record.draft.preliminaryScore,
          websiteProblemSignals(result)
        );
        record.row = draftRow(record.draft);
      }
      await persistOvertureWebsiteStage(runId, overtureJobId, { websiteStage: "done" });
    }
  }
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
    const freshEntry =
      (Array.isArray(freshSmart?.overtureJobs) ? freshSmart.overtureJobs : []).find(
        (e: any) => e?.jobId === overtureJobId
      ) ?? (freshSmart?.overture?.jobId === overtureJobId ? freshSmart.overture : null);
    // Only a completed website stage makes this merge final. A previously
    // merged entry without website intelligence (pre-fix) is reprocessed
    // instead of being a hard no-op, so Lighthouse can still run before final
    // scoring; existing candidates are refreshed in place (never duplicated)
    // and human review state is preserved.
    if (freshEntry?.mergedAt && freshEntry.websiteStage === "done") {
      return { merged: true as const, already: true as const };
    }
    const isReprocess = Boolean(freshEntry?.mergedAt);
    const freshResults = Array.isArray(fresh.results) ? (fresh.results as Array<Record<string, any>>) : [];
    const existingById = new Map(freshResults.map((item) => [String(item.id), item]));
    const newCandidates: SmartCandidate[] = [];
    let refreshed = 0;
    for (const candidate of assembled.candidates) {
      const existing = existingById.get(candidate.id);
      if (!existing) {
        newCandidates.push(candidate);
        continue;
      }
      // Re-qualify with the current pipeline, but never override a human
      // decision (reviewStatus / CRM link stay as the reviewer left them).
      existingById.set(candidate.id, {
        ...existing,
        ...candidate,
        reviewStatus: existing.reviewStatus ?? candidate.reviewStatus,
        existingLead: existing.existingLead ?? candidate.existingLead,
      });
      refreshed++;
    }
    const mergedResults = [
      ...Array.from(existingById.values()),
      ...newCandidates.map((candidate) => ({ ...candidate, runId })),
    ];
    const mergedRejected = (() => {
      const combined = [
        ...((freshSmart.rejected ?? []) as SmartRejected[]),
        ...preRejected,
        ...assembled.rejected,
      ];
      if (!isReprocess) return combined.slice(0, 300);
      // Reprocess: one entry per record, fresh reason wins, so the rejected
      // counts stay reconciled instead of accumulating on every retry.
      const byKey = new Map<string, SmartRejected>();
      for (const item of combined) {
        byKey.set(`${item.url ?? ""}|${item.company ?? ""}|${item.title ?? ""}`, item);
      }
      return Array.from(byKey.values()).slice(0, 300);
    })();
    const rejectedCounts: Record<string, number> = {};
    for (const item of mergedRejected) {
      const key = (item as SmartRejected).reject ?? "other";
      rejectedCounts[key] = (rejectedCounts[key] ?? 0) + 1;
    }
    const mergedDuplicates = (() => {
      const combined = [
        ...((freshSmart.duplicates ?? []) as Array<{ id: string; company: string; reason: string }>),
        ...assembled.duplicates,
      ];
      if (!isReprocess) return combined.slice(0, 200);
      return Array.from(new Map(combined.map((d) => [String(d.id), d])).values()).slice(0, 200);
    })();
    const prevStats = (freshSmart.stats ?? {}) as Record<string, number>;
    const stats = isReprocess
      ? {
          // Re-derived from the stored run so a retry never double-counts.
          scanned: Math.max(Number(prevStats.scanned ?? 0), rawRecords.length),
          relevant: mergedResults.length,
          verified: mergedResults.filter((item) =>
            String(item.classification ?? "").startsWith("explicit")
          ).length,
          inferred: mergedResults.filter(
            (item) => !String(item.classification ?? "").startsWith("explicit")
          ).length,
          rejected: mergedRejected.length,
          duplicates: mergedDuplicates.length,
          pendingReview: mergedResults.filter((item) => item.reviewStatus === "pending").length,
          approvedQualified: mergedResults.filter(
            (item) => item.reviewStatus === "approved" || item.reviewStatus === "in_crm"
          ).length,
        }
      : {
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
      candidates: newCandidates.length + refreshed,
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
        duplicates: mergedDuplicates,
        usage: {
          ...(freshSmart.usage ?? {}),
          overtureRecords: rawRecords.length,
          overtureCandidates: newCandidates.length + refreshed,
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
        ...(fresh.status === "no_matches" && mergedResults.length ? { status: "completed" } : {}),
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
      // skipDuplicates: a long-running merge (website stage + bounded AI wait)
      // can overlap a human approval of the same candidate id; the unique
      // primary key must never abort the whole merge transaction.
      const rows = pendingDrafts
        .filter((draft) => !existingDraftIds.has(draft.id))
        .map((draft) => ({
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
        }));
      if (rows.length) {
        await tx.researchSource.createMany({ data: rows, skipDuplicates: true });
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
