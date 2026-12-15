import { z } from "zod";
import { extractEvidence, type ExtractedEvidence } from "@/lib/ai/evidence-extract";
import { applyIcpsToSearch, type IcpSearchMergeInput } from "@/lib/icp";
import {
  canonicalUrl,
  companyKey,
  evaluateEvidence,
  type EvidenceRow,
  type Search,
  type SourceKind,
  type Strategy,
} from "@/lib/ai/discovery-strategy";

/**
 * Smart Discovery orchestration on top of the existing evidence engine.
 *
 * It never invents facts: feed entries are parsed deterministically, ICP
 * configuration only shapes the search plan, and a draft is never approved or
 * authorized automatically. Filtering is driven by the tenant's approved
 * profile and ICP, so every industry uses its own products, buyers, keywords
 * and exclusions.
 */

export const smartInput = z.object({
  icpIds: z.array(z.string().min(1).max(36)).min(1).max(5),
  location: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(20).default(5),
});
export type SmartInput = z.infer<typeof smartInput>;

export const smartFeedEntry = z.object({
  feedUrl: z.string().trim().url().max(1000),
  id: z.string().trim().max(300).optional(),
  title: z.string().trim().min(3).max(300),
  url: z.string().trim().url().max(1000),
  summary: z.string().max(2000).default(""),
  published: z.string().trim().max(30).optional(),
});
export type SmartFeedEntry = z.infer<typeof smartFeedEntry>;

export const MAX_SMART_ENTRIES = 60;
export const MAX_SMART_CANDIDATES = 50;

export type SmartDraft = {
  title: string;
  company: string | null;
  industry: string | null;
  location: string | null;
  url: string;
  evidence: string;
  kind: SourceKind;
  explicit: boolean;
  withdrawn: boolean;
  published?: string;
  deadline?: string;
  budget?: string;
  eligibility?: string;
  quantity?: string;
  contactChannel?: string;
  excerpts: Record<string, string | null>;
  missingFields: string[];
};

export type SmartCandidate = {
  id: string;
  company: string;
  title: string;
  url: string;
  evidence: string;
  kind: SourceKind;
  feedUrl?: string;
  location: string;
  industry: string;
  explicit: boolean;
  withdrawn: boolean;
  budget?: string;
  eligibility?: string;
  quantity?: string;
  contactChannel?: string;
  score: number;
  classification: string;
  breakdown: Record<string, number>;
  rankings: Array<{ product: string; matches: string[]; points: number; buyerFit: boolean; signals: string[] }>;
  reasons: string[];
  missing: string[];
  deadline?: string;
  published?: string;
  reviewStatus: "pending" | "approved" | "in_crm" | "rejected";
  existingLead?: boolean;
  draft?: SmartDraft;
};

export type SmartRejected = {
  title: string;
  company: string | null;
  url: string | null;
  feedUrl?: string;
  reject: string | null;
  reasons: string[];
};

export type SmartStats = {
  scanned: number;
  relevant: number;
  verified: number;
  inferred: number;
  rejected: number;
  duplicates: number;
  pendingReview: number;
  approvedQualified: number;
};

export type SmartAssembleResult = {
  candidates: SmartCandidate[];
  rejected: SmartRejected[];
  duplicates: Array<{ id: string; company: string; reason: string }>;
  stats: SmartStats;
};

export type SmartRecord = {
  id: string;
  draft: SmartDraft | null;
  row: EvidenceRow;
  feedUrl?: string;
  approvedEvidence?: boolean;
  existingLead?: boolean;
};

const value = (field: { value: string | null } | undefined) => field?.value ?? null;

function locationLabel(location: { locality?: string; city?: string; state?: string; country?: string }) {
  return [location.locality, location.city, location.state, location.country].filter(Boolean).join(", ");
}

function cap(value: string | null, max: number): string | null {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

function kindOf(text: string): SourceKind {
  if (/\btender\b/i.test(text)) return "tender";
  if (/\brequest for proposal|\brfp\b|\bproposal\b/i.test(text)) return "rfp";
  if (/\bprocurement\b|\bpurchase order\b/i.test(text)) return "procurement";
  if (/\bnotice\b|\bexpression of interest\b|\bcorrigendum\b/i.test(text)) return "notice";
  if (/\bsupplier\b|\bvendor\b/i.test(text)) return "supplier";
  return "request";
}

function excerptMap(evidence: ExtractedEvidence): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(evidence).map(([key, field]) => [key, field.excerpt ?? null])
  );
}

/** Approval can only proceed once these source-backed fields exist. */
export function missingForApproval(draft: SmartDraft): string[] {
  const missing: string[] = [];
  if (!draft.company) missing.push("organization");
  if (!draft.title) missing.push("requirement title");
  if (!draft.location) missing.push("location");
  if (!draft.industry) missing.push("buyer industry");
  if (!draft.url) missing.push("source URL");
  if (draft.evidence.trim().length < 15) missing.push("evidence summary");
  return missing;
}

/**
 * Deterministically extract one feed entry into a reviewable draft. Values are
 * only taken from the entry text; nothing is filled from the ICP.
 */
export function draftFromFeedEntry(entry: SmartFeedEntry): SmartDraft {
  const text = [entry.title, entry.summary].filter(Boolean).join("\n\n").trim();
  const evidence = extractEvidence(text, { sourceUrl: entry.url });
  const title = cap(value(evidence.title), 200) ?? cap(entry.title, 200) ?? "Untitled requirement";
  const summary = cap(entry.summary, 1800) ?? cap(entry.title, 1800) ?? title;
  const budgetAmount = value(evidence.budget);
  const currency = value(evidence.currency);
  const budget = budgetAmount
    ? currency && !budgetAmount.toUpperCase().includes(currency.toUpperCase())
      ? `${currency} ${budgetAmount}`
      : budgetAmount
    : null;
  const draft: SmartDraft = {
    title,
    company: cap(value(evidence.organization), 100),
    industry: cap(value(evidence.buyerIndustry), 100),
    location: cap(value(evidence.location), 100),
    url: entry.url,
    evidence: summary.length >= 15 ? summary : `${title} - ${summary}`.slice(0, 1800),
    kind: kindOf(text),
    explicit: value(evidence.explicitDemand) === "true",
    withdrawn: value(evidence.withdrawn) === "true",
    published: value(evidence.published) ?? undefined,
    deadline: value(evidence.deadline) ?? undefined,
    budget: budget ?? undefined,
    eligibility: cap(value(evidence.eligibility), 100) ?? undefined,
    quantity: cap(value(evidence.quantity), 100) ?? undefined,
    contactChannel: cap(value(evidence.channel), 100) ?? undefined,
    excerpts: excerptMap(evidence),
    missingFields: [],
  };
  draft.missingFields = missingForApproval(draft);
  return draft;
}

/** Build an evaluator row for a draft. It is explicitly NOT authorized. */
export function draftRow(draft: SmartDraft): EvidenceRow {
  return {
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
    authorized: false,
  };
}

/**
 * Merge approved ICPs into the smart search. Products are restricted to the
 * approved catalogue, location defaults from the ICP, and the strictest ICP
 * qualification threshold applies. Existing explicit values win.
 */
export function buildSmartSearch(
  profile: Strategy,
  icps: IcpSearchMergeInput[],
  input: SmartInput
): Search {
  const icpProducts = icps
    .flatMap((icp) => icp.products ?? [])
    .filter((product) => profile.products.includes(product));
  const base: Search = {
    // Hybrid keeps inferred potential customers separate from verified
    // requirements instead of silently treating listings as buying intent.
    mode: "hybrid",
    products: [],
    location: input.location ?? "",
    buyer: "",
    keywords: [],
    exclude: [],
    limit: input.limit,
    minimum: 0,
    icpIds: input.icpIds,
  };
  const merged = applyIcpsToSearch(icps, base);
  const products = Array.from(
    new Set([...icpProducts, ...merged.products.filter((product) => profile.products.includes(product))])
  );
  const threshold = icps.reduce((max, icp) => Math.max(max, Number(icp.scoreThreshold ?? 0)), 0);
  return {
    ...merged,
    products: products.length ? products.slice(0, 20) : profile.products,
    minimum: Math.min(100, Math.max(merged.minimum, threshold)),
  };
}

/** Location default shown in Smart Discovery for the selected ICP. */
export function icpLocationLabel(icp: {
  locations?: Array<{ locality?: string; city?: string; state?: string; country?: string }>;
}): string {
  const first = (icp.locations ?? []).map((location) => locationLabel(location)).find(Boolean);
  return first ?? "";
}

/**
 * Evaluate every record with the existing scoring engine, drop rejects and
 * duplicates, and keep rejected entries (with reasons) for the expandable
 * review section. Ranking is by score, then verified requirement first.
 */
export function assembleSmartResults(params: {
  records: SmartRecord[];
  profile: Strategy;
  search: Search;
  leads: Array<{ company: string | null; sourceUrl: string | null }>;
  today: string;
}): SmartAssembleResult {
  const { records, profile, search, leads, today } = params;
  const names = new Set(leads.map((lead) => companyKey(lead.company ?? "")).filter(Boolean));
  const urls = new Set<string>();
  for (const lead of leads) {
    try {
      if (lead.sourceUrl) urls.add(canonicalUrl(lead.sourceUrl));
    } catch {
      /* legacy free text */
    }
  }
  const batch = new Set<string>();
  const batchUrls = new Set<string>();
  const rejected: SmartRejected[] = [];
  const duplicates: Array<{ id: string; company: string; reason: string }> = [];
  const ranked = records
    .slice(0, 500)
    .map((record) => ({ record, evaluation: evaluateEvidence(record.row, profile, search, today) }))
    .sort((a, b) => b.evaluation.score - a.evaluation.score);

  const candidates: SmartCandidate[] = [];
  for (const { record, evaluation } of ranked) {
    const base = {
      id: record.id,
      company: record.row.company,
      title: record.row.title,
      url: record.row.url,
      evidence: record.row.evidence,
      kind: record.row.kind,
      feedUrl: record.feedUrl,
      location: record.row.location,
      industry: record.row.industry,
      explicit: record.row.explicit,
      withdrawn: record.row.withdrawn,
      budget: record.row.budget,
      eligibility: record.row.eligibility,
      quantity: record.row.quantity,
      contactChannel: record.row.contactChannel,
      score: evaluation.score,
      classification: evaluation.classification,
      breakdown: evaluation.breakdown,
      rankings: evaluation.rankings,
      reasons: evaluation.reasons,
      missing: evaluation.missing,
      deadline: record.row.deadline,
      published: record.row.published,
      existingLead: record.existingLead,
      draft: record.draft ?? undefined,
      reviewStatus: (record.existingLead
        ? "in_crm"
        : record.approvedEvidence
          ? "approved"
          : "pending") as SmartCandidate["reviewStatus"],
    };
    const rejectedBase = {
      title: base.title,
      company: base.company || null,
      url: base.url || null,
      feedUrl: base.feedUrl,
    };
    if (!companyKey(record.row.company)) {
      rejected.push({ ...rejectedBase, reject: "missing organization", reasons: ["No organization was found in the source"] });
      continue;
    }
    let url = record.row.url;
    if (!record.existingLead) {
      try {
        url = canonicalUrl(record.row.url);
      } catch {
        rejected.push({ ...rejectedBase, reject: "unsafe source URL", reasons: ["The source URL is not a valid public link"] });
        continue;
      }
    }
    if (evaluation.reject) {
      rejected.push({ ...rejectedBase, reject: evaluation.reject, reasons: evaluation.reasons });
      continue;
    }
    const key = companyKey(record.row.company);
    if ((!record.existingLead && names.has(key)) || batch.has(key) || urls.has(url) || batchUrls.has(url)) {
      duplicates.push({
        id: record.id,
        company: record.row.company,
        reason:
          record.existingLead || names.has(key)
            ? "Already in CRM or this search"
            : batch.has(key)
              ? "Duplicate organization in this search"
              : "Duplicate source URL",
      });
      continue;
    }
    batch.add(key);
    batchUrls.add(url);
    candidates.push(base);
  }

  const sorted = candidates.sort(
    (a, b) =>
      Number(b.classification.startsWith("explicit")) - Number(a.classification.startsWith("explicit")) ||
      b.score - a.score
  );
  const verified = sorted.filter((item) => item.classification.startsWith("explicit")).length;
  return {
    candidates: sorted.slice(0, MAX_SMART_CANDIDATES),
    rejected: rejected.slice(0, 200),
    duplicates: duplicates.slice(0, 100),
    stats: {
      scanned: records.length,
      relevant: sorted.length,
      verified,
      inferred: sorted.length - verified,
      rejected: rejected.length,
      duplicates: duplicates.length,
      pendingReview: sorted.filter((item) => item.reviewStatus === "pending").length,
      approvedQualified: sorted.filter(
        (item) => item.reviewStatus === "approved" || item.reviewStatus === "in_crm"
      ).length,
    },
  };
}
