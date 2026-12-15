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
