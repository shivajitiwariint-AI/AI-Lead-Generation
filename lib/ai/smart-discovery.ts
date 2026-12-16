import { z } from "zod";
import { extractEvidence, parseDate, type ExtractedEvidence } from "@/lib/ai/evidence-extract";
import { applyIcpsToSearch, type IcpSearchMergeInput } from "@/lib/icp";
import { TED_SEARCH_URL } from "@/lib/ted";
import { CF_SEARCH_URL } from "@/lib/contracts-finder";
import { FT_SEARCH_URL } from "@/lib/find-tender";
import { CA_OPEN_TENDERS_URL } from "@/lib/canadabuys";
import {
  canonicalUrl,
  companyKey,
  evaluateEvidence,
  type EvidenceRow,
  type Search,
  type SourceKind,
  type Strategy,
  type WebsiteEvidenceSignal,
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
  organization: z.string().trim().max(200).optional(),
});
export type SmartFeedEntry = z.infer<typeof smartFeedEntry>;

export const MAX_SMART_ENTRIES = 60;
export const MAX_SMART_CANDIDATES = 50;

export const MARKET_SCOPES = ["domestic", "international", "both"] as const;
export type MarketScope = (typeof MARKET_SCOPES)[number];

export const OPPORTUNITY_TYPES = [
  "all",
  "direct",
  "freelance",
  "government",
  "contract",
  "website",
  "international",
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

const OPPORTUNITY_SOURCES: Record<
  Exclude<OpportunityType, "all" | "international">,
  SourceKind[]
> = {
  direct: ["business", "request", "website"],
  freelance: ["request", "rfp", "notice"],
  government: ["tender", "procurement", "notice", "rfp"],
  contract: ["request", "rfp", "procurement"],
  website: ["website", "business"],
};

/**
 * Map the selected opportunity types to permitted evidence source kinds.
 * `all` (or no selection) means every source the approved profile permits.
 */
export function opportunitySources(types: OpportunityType[] = []): SourceKind[] | undefined {
  if (!types.length || types.includes("all")) return undefined;
  const picked = new Set<SourceKind>();
  for (const type of types) {
    if (type === "international" || type === "all") continue;
    for (const source of OPPORTUNITY_SOURCES[type]) picked.add(source);
  }
  return picked.size ? Array.from(picked) : undefined;
}

/** Evidence kinds that only government/contract style searches may consume. */
export const GOVERNMENT_SOURCE_KINDS: readonly SourceKind[] = [
  "tender",
  "procurement",
  "rfp",
  "notice",
];

/** True when the permitted kinds contain no government/procurement source at all. */
export function excludesGovernmentSources(permitted: SourceKind[] | undefined): boolean {
  if (!permitted) return false;
  return !GOVERNMENT_SOURCE_KINDS.some((kind) => permitted.includes(kind));
}

const TENDER_FEED_HOSTS: string[] = Array.from(
  new Set(
    [TED_SEARCH_URL, CF_SEARCH_URL, FT_SEARCH_URL, CA_OPEN_TENDERS_URL, "https://freetender.net/feed.xml"]
      .map((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
        } catch {
          return "";
        }
      })
      .filter(Boolean)
  )
);

/**
 * Government tender feeds are identified by origin, not title wording: a
 * Direct/Website search must never evaluate tender notices (their titles
 * often read like plain requests), while government and contract searches
 * keep consuming them. Returns "tender" for known tender feed URLs.
 */
export function tenderFeedKind(feedUrl?: string | null): SourceKind | null {
  if (!feedUrl) return null;
  let host = "";
  try {
    host = new URL(feedUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
  for (const known of TENDER_FEED_HOSTS) {
    if (host === known || host.endsWith(`.${known}`)) return "tender";
  }
  return null;
}

export type OvertureSourceMeta = {
  source: "overture_places";
  sourceRecordId: string;
  category: string | null;
  website: string | null;
  datasetRelease: string | null;
  dataset: string | null;
  provider: string | null;
  license: string | null;
  confidence: number | null;
  attribution: string;
  overtureJobId: string;
  overtureRunId: string;
};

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
  /** How the facts were obtained during the staged workflow. */
  extraction?: "deterministic" | "local_ai";
  warnings?: string[];
  /** Present only for Overture directory records (inferred prospects). */
  sourceMeta?: OvertureSourceMeta;
  /** Score before evidence re-evaluation (merge pipeline only). */
  preliminaryScore?: number;
  /** Factual local-Lighthouse observation for human review; never scoring text. */
  websiteObservation?: string;
  /** Measured website problems (one per domain) used for bounded scoring. */
  websiteSignals?: WebsiteEvidenceSignal[];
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
  score?: number;
  product?: string;
  extraction?: string;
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
  if (/\bprocurement\b|\bpurchase order\b|\bsupply of\b|\bpurchase of\b/i.test(text)) return "procurement";
  if (/\bnotice\b|\bexpression of interest\b|\bcorrigendum\b/i.test(text)) return "notice";
  if (/\bsupplier\b|\bvendor\b/i.test(text)) return "supplier";
  return "request";
}

function excerptMap(evidence: ExtractedEvidence): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(evidence).map(([key, field]) => [key, field.excerpt ?? null])
  );
}

/**
 * Preliminary screen for website intelligence: the record passed every hard
 * eligibility filter (source/location/buyer/keyword/product) - i.e. it is
 * either already passing or rejected only by the minimum-score gate - and
 * has a public HTTPS website to analyze. Records failing hard filters never
 * reach Lighthouse.
 */
export function preliminaryEligibleForWebsite(
  evaluation: { reject: string | null },
  url: string | undefined | null
): boolean {
  if (!url || !url.startsWith("https://")) return false;
  return evaluation.reject === null || evaluation.reject === "minimum score";
}

/**
 * One-line factual summary of a local Lighthouse observation for evidence
 * text. Returns null when nothing usable was observed. Scores are reported
 * as measured; no points are implied by the summary itself.
 */
export function websiteObservationSummary(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, any>;
  const when = typeof r.fetchedAt === "string" ? r.fetchedAt.slice(0, 10) : "unknown date";
  if (r.available !== true) {
    return `Website check ${when}: site could not be loaded${r.error ? ` (${String(r.error).slice(0, 160)})` : ""}.`;
  }
  const scores = r.scores ?? {};
  const fmt = (v: unknown) => (typeof v === "number" ? String(v) : "n/a");
  const metrics = r.metrics ?? {};
  const issues = (Array.isArray(r.audits) ? r.audits : [])
    .filter((a: any) => typeof a?.score === "number" && a.score < 100)
    .slice(0, 3)
    .map((a: any) => String(a.title ?? a.id ?? "").slice(0, 80))
    .filter(Boolean);
  return [
    `Website check ${when}: Performance ${fmt(scores.performance)}, Accessibility ${fmt(scores.accessibility)}, Best practices ${fmt(scores.bestPractices)}, SEO ${fmt(scores.seo)}; LCP ${fmt(metrics.lcpMs)}ms, TBT ${fmt(metrics.tbtMs)}ms.`,
    issues.length ? `Observed issues: ${issues.join("; ")}.` : "No failed audits among those checked.",
  ].join(" ");
}

/**
 * Whether an identical-search saved result may be served instead of running
 * the pipeline again. Reusable only when it did not fail and carries real
 * qualification stats (scanned > 0). An intentional Retry always reprocesses:
 * raw retrieval stays cached, only final qualification is recomputed.
 */
export function savedResultReusable(
  saved: { status: string; criteria: unknown } | undefined,
  forceRetry: boolean
): boolean {
  if (forceRetry || !saved) return false;
  const stats = (saved.criteria as { smart?: { stats?: { scanned?: number } } } | null)?.smart?.stats;
  return saved.status !== "failed" && !!stats && Number(stats.scanned ?? 0) > 0;
}

/** Fixed probe audit set -> problem domain attribution (no guesses). */
const AUDIT_DOMAIN: Record<string, string> = {
  "document-title": "seo",
  "meta-description": "seo",
  viewport: "seo",
  "is-crawlable": "seo",
  "errors-in-console": "best-practices",
  "server-response-time": "performance",
  "largest-contentful-paint": "performance",
  "total-blocking-time": "performance",
  "cumulative-layout-shift": "performance",
  "render-blocking-resources": "performance",
};

/**
 * Reduce a local Lighthouse result to at most one measured-problem signal per
 * domain. Only actual measurements are used (category scores, LCP/TBT, failed
 * audit ids from the fixed probe set) - never the summary wording - so no
 * problem can be fabricated and the same observation can never score twice.
 * A site that could not be loaded yields no signals (nothing was measured).
 */
export function websiteProblemSignals(result: unknown): WebsiteEvidenceSignal[] {
  if (!result || typeof result !== "object") return [];
  const r = result as Record<string, any>;
  if (r.available !== true) return [];
  const scores = (r.scores ?? {}) as Record<string, unknown>;
  const metrics = (r.metrics ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const failed = (Array.isArray(r.audits) ? r.audits : []).filter(
    (a: any) => typeof a?.score === "number" && a.score < 100
  ) as Array<{ id?: string }>;
  const failedFor = (domain: string) =>
    failed.filter((a) => AUDIT_DOMAIN[String(a.id)] === domain).map((a) => String(a.id));
  const signals: WebsiteEvidenceSignal[] = [];
  const push = (domain: string, facts: Array<string | null>) => {
    const evidence = facts.filter(Boolean).join(", ");
    if (evidence) signals.push({ domain, evidence });
  };
  {
    const perf = num(scores.performance);
    const lcp = num(metrics.lcpMs);
    const tbt = num(metrics.tbtMs);
    const ids = failedFor("performance");
    if ((perf !== null && perf < 90) || (lcp !== null && lcp > 2500) || (tbt !== null && tbt > 200) || ids.length) {
      push("performance", [
        perf !== null ? `Performance ${perf}/100` : null,
        lcp !== null ? `LCP ${lcp}ms` : null,
        tbt !== null && tbt > 200 ? `TBT ${tbt}ms` : null,
        ids.length ? `failed audits: ${ids.join(", ")}` : null,
      ]);
    }
  }
  for (const [domain, key] of [
    ["seo", "seo"],
    ["accessibility", "accessibility"],
    ["best-practices", "bestPractices"],
  ] as const) {
    const score = num(scores[key]);
    const ids = failedFor(domain);
    if ((score !== null && score < 90) || ids.length) {
      push(domain, [
        score !== null ? `${domain === "best-practices" ? "Best practices" : domain === "seo" ? "SEO" : "Accessibility"} ${score}/100` : null,
        ids.length ? `failed audits: ${ids.join(", ")}` : null,
      ]);
    }
  }
  return signals;
}

/**
 * Attach the factual website observation (for human review) and the measured
 * problem signals (for bounded, deterministic scoring) to a draft. The
 * observation text itself never enters the extracted evidence, so it can never
 * self-match keywords; only the structured signals can add points, and only
 * through the fixed rules in websiteEvidencePoints.
 */
export function applyWebsiteObservation(
  draft: SmartDraft,
  observation: string,
  preliminaryScore: number | undefined,
  signals?: WebsiteEvidenceSignal[]
): SmartDraft {
  return {
    ...draft,
    preliminaryScore,
    websiteObservation: observation,
    websiteSignals: signals?.length ? signals : undefined,
  };
}

/** Only non-conflicting values may enter a draft; conflicts stay manual. */
function resolved(field: { value: string | null; kind: string } | undefined): string | null {
  return field && field.kind !== "conflict" ? field.value : null;
}

function labelledOrganization(text: string): string | null {
  for (const label of [
    "organization name",
    "organisation name",
    "organization",
    "organisation",
    "buyer name",
    "buyer",
    "procuring authority",
    "department",
    "issuer",
  ]) {
    const match = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, "im").exec(text);
    const found = cap(match?.[1] ?? null, 100);
    if (found) return found;
  }
  return null;
}

function labelledDate(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const pattern = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, "gim");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const date = parseDate(match[1]);
      if (date) return date;
    }
  }
  return null;
}

const ORG_SUFFIX =
  /\b(Department|Authority|Corporation|Commission|Council|Board|Ministry|Directorate|Municipality|University|Institute|Limited|Ltd\.?|Trust|Society)\b/;
const ORG_CONNECTOR = /^(of|and|for|the|&)$/;

/**
 * Structured feed descriptions often read "Buyer · Country · Sector · Closes
 * date". When the last segment is clearly a closing-date marker, the first
 * segment is used verbatim as the organization and the date is parsed.
 * Purely source-grounded.
 */
function segmentMetadata(text: string): { organization?: string; closing?: string } {
  for (const line of String(text ?? "").split(/\n+/)) {
    const parts = line
      .split("·")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length < 3) continue;
    const closingMatch = /^clos(?:e|es|ing)\s*[:\-]?\s*(.+)$/i.exec(parts[parts.length - 1]);
    if (!closingMatch) continue;
    const organization = parts[0];
    return {
      organization:
        organization.length >= 3 &&
        organization.length <= 120 &&
        !/^\d/.test(organization) &&
        !/^clos(?:e|es|ing)\b/i.test(organization)
          ? organization
          : undefined,
      closing: parseDate(closingMatch[1]) ?? undefined,
    };
  }
  return {};
}

/**
 * Conservative organization span taken verbatim from the source.
 *
 * Only a clearly bounded segment is used (line, dash, colon, comma or
 * bracket) and an over-long capitalized run is refused instead of being
 * truncated into a wrong buyer name. Nothing is invented.
 */
export function organizationFromText(raw: string): string | null {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!text) return null;
  const segments = text
    .split(/\n| - |: |, |; |\(|\)|\|/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const found: string[] = [];
  for (const segment of segments) {
    const department = /^(?:The )?(?:Department|Ministry) of ([A-Z][\w&.,'()/-]*(?: (?:of|and|for|the|&) [A-Z][\w&.,'()/-]*| [A-Z][\w&.,'()/-]*){0,5})/.exec(
      segment
    );
    if (department) found.push(department[0].replace(/^The /, "").trim());
    const suffix = ORG_SUFFIX.exec(segment);
    if (!suffix) continue;
    const before = segment.slice(0, suffix.index).trim();
    const tokens = before.split(" ").filter(Boolean);
    const words: string[] = [];
    let uncertain = false;
    for (let index = tokens.length - 1; index >= 0; index--) {
      const token = tokens[index];
      if (/^[A-Z][\w&.,'()/-]*$/.test(token) || (ORG_CONNECTOR.test(token) && words.length)) {
        if (words.length >= 6) {
          uncertain = true;
          break;
        }
        words.unshift(token);
        continue;
      }
      break;
    }
    if (uncertain || !words.length) continue;
    found.push([...words, suffix[0]].join(" ").replace(/^The /, "").trim());
  }
  const valid = found.filter((value) => value.length >= 8 && value.length <= 120);
  return valid.length ? valid.sort((a, b) => b.length - a.length)[0] : null;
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
 * Merge grounded extraction results into a draft without overwriting facts
 * that were already determined. Used after the bounded local-AI stage.
 */
export function applyExtractedFacts(
  draft: SmartDraft,
  extracted: ExtractedEvidence
): { draft: SmartDraft; filled: string[] } {
  const next: SmartDraft = { ...draft, excerpts: { ...draft.excerpts } };
  const filled: string[] = [];
  const write = (key: keyof SmartDraft, value: string | null | undefined) => {
    const current = next[key] as unknown;
    if ((current === null || current === undefined || current === "") && value) {
      (next as unknown as Record<string, unknown>)[key] = value;
      filled.push(String(key));
    }
  };
  write("company", resolved(extracted.organization));
  write("industry", resolved(extracted.buyerIndustry));
  write("location", resolved(extracted.location));
  write("published", resolved(extracted.published));
  write("deadline", resolved(extracted.deadline));
  write("budget", resolved(extracted.budget));
  write("eligibility", resolved(extracted.eligibility));
  write("quantity", resolved(extracted.quantity));
  write("contactChannel", resolved(extracted.channel));
  if (!next.explicit && resolved(extracted.explicitDemand) === "true") {
    next.explicit = true;
    filled.push("explicit");
  }
  if (!next.withdrawn && resolved(extracted.withdrawn) === "true") {
    next.withdrawn = true;
    filled.push("withdrawn");
  }
  next.missingFields = missingForApproval(next);
  return { draft: next, filled };
}

/**
 * Whether a bounded grounded-extraction attempt is worth it. Entries the
 * engine already rejected for product/industry/location/date reasons are
 * clearly irrelevant and never consume AI; potentially relevant entries with
 * missing facts do.
 */
export function needsGroundedExtraction(
  draft: SmartDraft,
  evaluation: { reject: string | null; rankings: Array<{ points: number }> }
): boolean {
  const extractable = new Set(["no explicit requirement", "insufficient evidence", "minimum score"]);
  if (evaluation.reject && !extractable.has(evaluation.reject)) return false;
  if (!(evaluation.rankings[0]?.points ?? 0)) return false;
  return !draft.company || !draft.explicit || !draft.deadline;
}

/**
 * Feed summaries arrive as one collapsed line. Re-insert line breaks before
 * known field labels so labelled extraction stops at the correct value; the
 * characters themselves are unchanged (whitespace only).
 */
const FIELD_LABELS =
  "organization|organisation|organization name|organisation name|buyer|buyer name|department|issuer|procuring authority|location|city|state|place of work|industry|buyer industry|sector|closing date|bid submission end date|bid end date|tender closing date|submission deadline|last date|due date|deadline|published|publication date|published on|issue date|posted|title|subject|requirement|requirement title|tender name|project|contact|submission|submit to|portal|eligibility|qualification|quantity|qty|budget|tender value|contract value";
export function normalizeFeedText(raw: string): string {
  return String(raw ?? "")
    .replace(new RegExp(`\\s+(?=(?:${FIELD_LABELS})\\s*[:\\-])`, "gi"), "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/**
 * Deterministically extract one feed entry into a reviewable draft. Values are
 * only taken from the entry text/metadata; nothing is filled from the ICP.
 */
export function draftFromFeedEntry(entry: SmartFeedEntry): SmartDraft {
  const text = normalizeFeedText([entry.title, entry.summary].filter(Boolean).join("\n\n"));
  const evidence = extractEvidence(text, { sourceUrl: entry.url });
  const segments = segmentMetadata(text);
  const title = cap(resolved(evidence.title), 200) ?? cap(entry.title, 200) ?? "Untitled requirement";
  const summary = cap(entry.summary, 1800) ?? cap(entry.title, 1800) ?? title;
  const budgetAmount = resolved(evidence.budget);
  const currency = resolved(evidence.currency);
  const budget = budgetAmount
    ? currency && !budgetAmount.toUpperCase().includes(currency.toUpperCase())
      ? `${currency} ${budgetAmount}`
      : budgetAmount
    : null;
  const draft: SmartDraft = {
    title,
    company:
      cap(entry.organization ?? null, 100) ??
      labelledOrganization(text) ??
      cap(resolved(evidence.organization), 100) ??
      segments.organization ??
      organizationFromText(text),
    industry: cap(resolved(evidence.buyerIndustry), 100),
    location: cap(resolved(evidence.location), 100),
    url: entry.url,
    evidence: summary.length >= 15 ? summary : `${title} - ${summary}`.slice(0, 1800),
    kind: kindOf(text),
    explicit: resolved(evidence.explicitDemand) === "true",
    withdrawn: resolved(evidence.withdrawn) === "true",
    published:
      resolved(evidence.published) ??
      labelledDate(text, ["published", "publication date", "published on", "issue date", "posted", "tender published date"]) ??
      (entry.published && /^\d{4}-\d{2}-\d{2}$/.test(entry.published) ? entry.published : undefined),
    deadline:
      resolved(evidence.deadline) ??
      labelledDate(text, [
        "closing date",
        "closes",
        "close date",
        "bid submission end date",
        "bid end date",
        "tender closing date",
        "submission deadline",
        "last date",
        "due date",
        "deadline",
      ]) ??
      segments.closing ??
      undefined,
    budget: budget ?? undefined,
    eligibility: cap(resolved(evidence.eligibility), 100) ?? undefined,
    quantity: cap(resolved(evidence.quantity), 100) ?? undefined,
    contactChannel: cap(resolved(evidence.channel), 100) ?? undefined,
    excerpts: excerptMap(evidence),
    missingFields: [],
    extraction: "deterministic",
  };
  draft.missingFields = missingForApproval(draft);
  return draft;
}

/**
 * Normalize one Overture Places record (worker output) into a reviewable
 * Smart draft. Directory records are potential businesses only: kind
 * "business", explicit always false, never a confirmed buyer requirement.
 * Only source-present fields are used; nothing is invented.
 */
export function draftFromOvertureRecord(
  record: unknown,
  meta: { overtureJobId: string; overtureRunId: string }
): { draft: SmartDraft; sourceRecordId: string } | null {
  if (!record || typeof record !== "object") return null;
  const row = record as Record<string, unknown>;
  const name = cap(typeof row.name === "string" ? row.name : null, 100);
  if (!name) return null;
  const category = cap(typeof row.category === "string" ? row.category : null, 80);
  const websiteRaw = typeof row.website === "string" ? row.website.trim() : "";
  let website: string | null = null;
  try {
    const url = new URL(websiteRaw);
    if (url.protocol === "https:" || url.protocol === "http:") website = url.toString().slice(0, 300);
  } catch {
    website = null;
  }
  const locality = cap(typeof row.locality === "string" ? row.locality : null, 100);
  const region = cap(typeof row.region === "string" ? row.region : null, 100);
  const country = cap(typeof row.country === "string" ? row.country : null, 100);
  const locationText = [locality, region, country].filter(Boolean).join(", ") || null;
  const provenance = (row.provenance ?? {}) as Record<string, unknown>;
  const dataset = cap(typeof provenance.dataset === "string" ? provenance.dataset : null, 100);
  const provider = cap(typeof provenance.provider === "string" ? provenance.provider : null, 100);
  const license = cap(typeof provenance.license === "string" ? provenance.license : null, 100);
  const datasetRelease = cap(typeof row.datasetRelease === "string" ? row.datasetRelease : null, 30);
  const attribution =
    cap(typeof row.attribution === "string" ? row.attribution : null, 300) ??
    "Overture Maps Foundation - Places";
  const confidence = typeof row.confidence === "number" && Number.isFinite(row.confidence) ? row.confidence : null;
  const categoryLabel = category ? category.replace(/_/g, " ") : null;
  const title = categoryLabel
    ? `${categoryLabel}${locality ? ` in ${locality}` : ""}`.slice(0, 200)
    : `Business listing${locality ? ` in ${locality}` : ""}`.slice(0, 200);
  const evidence = [
    `Overture Maps Places directory listing for ${name} (inferred prospect, not a buyer requirement).`,
    categoryLabel ? `Category: ${categoryLabel}.` : null,
    locationText ? `Location: ${locationText}.` : null,
    // "URL:" not "Website:" - the label word itself must not manufacture
    // product-token relevance for website products.
    website ? `URL: ${website}.` : "No website listed in the directory record.",
    `Dataset release ${datasetRelease ?? "unknown"}; source ${provider ?? "unknown"}/${dataset ?? "unknown"}` +
      `${license ? ` (${license})` : ""}; confidence ${confidence ?? "unknown"}.`,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 1800);
  const draft: SmartDraft = {
    title,
    company: name,
    industry: categoryLabel,
    location: locationText,
    url: website ?? "",
    evidence,
    kind: "business",
    explicit: false,
    withdrawn: false,
    excerpts: {
      organization: name,
      buyerIndustry: categoryLabel,
      location: locationText,
      title,
    },
    missingFields: [],
    extraction: "deterministic",
    sourceMeta: {
      source: "overture_places",
      sourceRecordId: cap(typeof row.sourceRecordId === "string" ? row.sourceRecordId : null, 64) ?? "",
      category,
      website,
      datasetRelease,
      dataset,
      provider,
      license,
      confidence,
      attribution,
      overtureJobId: meta.overtureJobId,
      overtureRunId: meta.overtureRunId,
    },
  };
  draft.missingFields = missingForApproval(draft);
  return { draft, sourceRecordId: draft.sourceMeta?.sourceRecordId ?? "" };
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
    websiteSignals: draft.websiteSignals,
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
  input: SmartInput,
  context?: { planningSignals?: string[]; marketScope?: MarketScope; sources?: SourceKind[] }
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
  const planningSignals = Array.from(new Set(context?.planningSignals ?? [])).slice(0, 40);
  const permitted = (kind: SourceKind) =>
    (!profile.template.sources || profile.template.sources.includes(kind)) &&
    (!profile.sources || profile.sources.includes(kind));
  const sources = (context?.sources ?? []).filter(permitted);
  const remote = (context?.marketScope ?? "domestic") !== "domestic";
  return {
    ...merged,
    products: products.length ? products.slice(0, 20) : profile.products,
    minimum: Math.min(100, Math.max(merged.minimum, threshold)),
    ...(sources.length ? { sources } : {}),
    ...(remote ? { remote: true } : {}),
    ...(planningSignals.length ? { planningSignals } : {}),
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
      score: base.score,
      product: base.rankings[0]?.product,
      extraction: base.draft?.extraction,
    };
    // Report the engine's actual reason first; a missing organization is
    // additional context, not a replacement for e.g. a product mismatch.
    const organizationMissing = !companyKey(record.row.company);
    const withOrganizationNote = (reasons: string[]) =>
      organizationMissing ? ["Missing buyer organization in the source", ...reasons] : reasons;
    if (evaluation.reject) {
      rejected.push({
        ...rejectedBase,
        reject: evaluation.reject,
        reasons: withOrganizationNote(evaluation.reasons),
      });
      continue;
    }
    if (organizationMissing) {
      rejected.push({
        ...rejectedBase,
        reject: "missing organization",
        reasons: ["No organization could be grounded in the source; enter it manually"],
      });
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
