import { z } from "zod";

/**
 * UK Find a Tender OCDS connector (official open data, OGL v3).
 *
 * Endpoint (verified live 2026-12-15 against the official developer docs):
 * GET https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages
 * with `stages=tender,planning`, `limit` and cursor pagination via
 * `links.next`. (The legacy `/api/2/releases` endpoint now returns 404.)
 * Find a Tender covers above-threshold notices UK-wide under the
 * Procurement Act 2023; Contracts Finder covers below-threshold England -
 * the Smart pipeline deduplicates overlapping buyer+title entries.
 * Notice pages/documents are never fetched; only canonical notice URLs
 * are linked.
 */

export const FT_SEARCH_URL =
  "https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages";
export const FT_NOTICE_BASE_URL = "https://www.find-tender.service.gov.uk/Notice";
export const FT_ATTRIBUTION = "Crown Copyright - Find a Tender (Open Government Licence v3.0)";
export const FT_MAX_PAGES = 5;

const moneySchema = z.object({ amount: z.number().optional(), currency: z.string().optional() }).passthrough();
const releaseSchema = z
  .object({
    ocid: z.string().optional(),
    id: z.string().min(1),
    date: z.string().optional(),
    tag: z.array(z.string()).optional(),
    buyer: z.object({ name: z.string().optional() }).passthrough().optional(),
    tender: z
      .object({
        title: z.string().optional(),
        description: z.string().optional(),
        status: z.string().optional(),
        value: moneySchema.optional(),
        tenderPeriod: z.object({ endDate: z.string().optional() }).passthrough().optional(),
        classification: z.object({ id: z.string().optional(), description: z.string().optional() }).passthrough().optional(),
        documents: z.array(z.object({ url: z.string().nullish() }).passthrough()).optional(),
      })
      .passthrough()
      .optional(),
    parties: z
      .array(z.object({ name: z.string().optional(), roles: z.array(z.string()).optional() }).passthrough())
      .optional(),
  })
  .passthrough();
const responseSchema = z
  .object({
    releases: z.array(releaseSchema),
    links: z.object({ next: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();
type FtResponse = z.infer<typeof responseSchema>;
type FtRelease = z.infer<typeof releaseSchema>;

export type FindTenderOpportunity = {
  id: string;
  ocid: string | null;
  title: string;
  buyer: string | null;
  buyerCountry: string;
  published: string | null;
  deadline: string | null;
  value: number | null;
  currency: string | null;
  cpv: string | null;
  cpvDescription: string | null;
  description: string;
  category: "active_notice" | "planned_notice";
  url: string;
};

export class FindTenderError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const cleanKeyword = (value: string) =>
  String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 100);

function keywordMatches(text: string, keywords: string[]): boolean {
  const haystack = ` ${text.toLowerCase()} `;
  return keywords.some((keyword) => {
    const phrase = keyword.toLowerCase();
    if (phrase && haystack.includes(phrase)) return true;
    const tokens = phrase.split(/[^a-z0-9]+/).filter((token) => token.length >= 4);
    return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
  });
}

function noticeUrl(release: FtRelease): string {
  const doc = (release.tender?.documents ?? []).find(
    (d) => typeof d.url === "string" && /^https:\/\//i.test(d.url as string)
  );
  if (doc?.url) return doc.url;
  return `${FT_NOTICE_BASE_URL}/${release.id}`;
}

/** Pure filter+normalize over already-fetched releases (unit-testable). */
export function findTenderOpportunities(
  releases: FtRelease[],
  keywords: string[],
  today: string
): FindTenderOpportunity[] {
  const clean = Array.from(new Set(keywords.map(cleanKeyword).filter((k) => k.length >= 2))).slice(0, 10);
  const out: FindTenderOpportunity[] = [];
  for (const release of releases) {
    const tags = release.tag ?? [];
    const tender = release.tender ?? {};
    const status = (tender.status ?? "").toLowerCase();
    let category: FindTenderOpportunity["category"] | null = null;
    if (tags.includes("tender") || status === "active") category = "active_notice";
    else if (tags.includes("planning") || status === "planned") category = "planned_notice";
    if (!category) continue;
    const title = (tender.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    const deadline = tender.tenderPeriod?.endDate ? tender.tenderPeriod.endDate.slice(0, 10) : null;
    if (category === "active_notice" && deadline && deadline < today) continue;
    const buyer =
      release.buyer?.name ??
      (release.parties ?? []).find((party) => (party.roles ?? []).includes("buyer"))?.name ??
      null;
    const description = (tender.description ?? "").replace(/\s+/g, " ").trim().slice(0, 1500);
    const cpvDescription = tender.classification?.description ?? null;
    const text = `${title} ${description} ${cpvDescription ?? ""} ${buyer ?? ""}`;
    if (clean.length && !keywordMatches(text, clean)) continue;
    out.push({
      id: release.id,
      ocid: release.ocid ?? null,
      title: title.slice(0, 300),
      buyer,
      buyerCountry: "GB",
      published: release.date ? release.date.slice(0, 10) : null,
      deadline,
      value: typeof tender.value?.amount === "number" ? tender.value.amount : null,
      currency: tender.value?.currency ?? null,
      cpv: tender.classification?.id ?? null,
      cpvDescription,
      description,
      category,
      url: noticeUrl(release),
    });
  }
  return out;
}

export type FtFeedEntry = {
  feedUrl: string;
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  organization?: string;
};

/** Normalize Find a Tender opportunities into Smart feed entries. */
export function findTenderNoticesToEntries(notices: FindTenderOpportunity[]): FtFeedEntry[] {
  return notices.map((notice) => ({
    feedUrl: FT_SEARCH_URL,
    id: notice.id,
    title: notice.title,
    url: notice.url,
    published: notice.published ?? undefined,
    organization: notice.buyer ?? undefined,
    summary: [
      notice.buyer ? `Buyer: ${notice.buyer}` : null,
      "Location: United Kingdom",
      notice.cpvDescription ? `Industry: ${notice.cpvDescription}` : null,
      notice.category === "planned_notice" ? "Planned procurement notice (not yet a live tender)." : null,
      notice.description || notice.title,
      notice.deadline ? `Closing date: ${notice.deadline}` : null,
      notice.value !== null
        ? `Estimated value: ${notice.currency ?? ""} ${notice.value.toLocaleString("en-GB")}`.trim()
        : null,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
  }));
}

async function fetchPage(url: string): Promise<FtResponse> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "AI-Lead-Generation discovery connector (open data)" },
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new FindTenderError("FT_UNREACHABLE", "Find a Tender could not be reached.", 502);
  }
  if (res.status === 429) {
    throw new FindTenderError("FT_RATE_LIMITED", "Find a Tender rate limit reached; retry shortly.", 429);
  }
  if (!res.ok) {
    throw new FindTenderError("FT_FAILED", `Find a Tender returned HTTP ${res.status}.`, 502);
  }
  const json = await res.json().catch(() => null);
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) {
    throw new FindTenderError("FT_INVALID", "Find a Tender returned an unexpected response shape.", 502);
  }
  return parsed.data;
}

function safeNextUrl(next: string | undefined): string | null {
  if (!next) return null;
  try {
    const url = new URL(next);
    if (url.protocol !== "https:" || url.hostname !== "www.find-tender.service.gov.uk") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Fetch bounded Find a Tender tender-stage releases (server-side stage
 * filter) and client-filter by approved keywords. Page count is capped.
 */
export async function searchFindTender(params: {
  keywords: string[];
  limit?: number;
  maxPages?: number;
  today?: string;
}): Promise<{ total: number; scanned: number; query: string; notices: FindTenderOpportunity[] }> {
  const keywords = Array.from(
    new Set(params.keywords.map(cleanKeyword).filter((keyword) => keyword.length >= 2))
  ).slice(0, 10);
  if (!keywords.length) {
    throw new FindTenderError("NO_KEYWORDS", "At least one approved keyword is required.");
  }
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const maxPages = Math.min(FT_MAX_PAGES, Math.max(1, params.maxPages ?? 3));
  const today = params.today ?? new Date().toISOString().slice(0, 10);
  const releases: FtRelease[] = [];
  let scanned = 0;
  // The live API returns zero results for a comma-joined stages list
  // (verified 2026-12-15), so each stage is fetched in its own pass.
  for (const stage of ["tender", "planning"]) {
    let url: string | null = `${FT_SEARCH_URL}?stages=${stage}&limit=100`;
    for (let page = 0; page < maxPages && url; page++) {
      const data = await fetchPage(url);
      scanned += data.releases.length;
      releases.push(...data.releases);
      url = safeNextUrl(data.links?.next);
    }
  }
  const notices = findTenderOpportunities(releases, keywords, today).slice(0, limit);
  return { total: notices.length, scanned, query: keywords.join(" OR "), notices };
}
