import { z } from "zod";

/**
 * UK Contracts Finder OCDS connector (official open data).
 *
 * Endpoint (verified live 2026-12-15): GET
 * https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search
 * with cursor pagination (`limit` + `links.next`). The endpoint does not
 * filter by keyword server-side (verified live: keyword parameters are
 * ignored), so this connector scans a bounded number of the most recent
 * releases and filters client-side by the caller's approved keywords,
 * keeping active tenders, amendments and planning notices only. Awards are
 * historical and are never returned as live opportunities.
 * Attribution: Cabinet Office / Crown Commercial Service (Open Government
 * Licence). Notice documents and entry links are never fetched.
 */

export const CF_SEARCH_URL =
  "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search";
export const CF_ATTRIBUTION = "Cabinet Office / Crown Commercial Service - Contracts Finder (OGL)";
export const CF_MAX_PAGES = 5;

const moneySchema = z.object({ amount: z.number().optional(), currency: z.string().optional() }).passthrough();
const releaseSchema = z
  .object({
    id: z.string().min(1),
    date: z.string().optional(),
    tag: z.array(z.string()).optional(),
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
      .array(
        z
          .object({ name: z.string().optional(), roles: z.array(z.string()).optional() })
          .passthrough()
      )
      .optional(),
  })
  .passthrough();
const responseSchema = z
  .object({
    releases: z.array(releaseSchema),
    links: z.object({ next: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();
type CfResponse = z.infer<typeof responseSchema>;
type CfRelease = z.infer<typeof releaseSchema>;

export type ContractsFinderOpportunity = {
  id: string;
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
  category: "active_notice" | "amendment" | "planned_notice";
  url: string;
};

export class ContractsFinderError extends Error {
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

function noticeUrl(release: CfRelease): string {
  const doc = (release.tender?.documents ?? []).find((d) => typeof d.url === "string" && /^https:\/\//i.test(d.url!!));
  if (doc?.url) return doc.url;
  const uuid = release.id.slice(0, 36);
  return `https://www.contractsfinder.service.gov.uk/Notice/${uuid}`;
}

function categoryOf(tags: string[]): ContractsFinderOpportunity["category"] | null {
  if (tags.includes("tender")) return "active_notice";
  if (tags.includes("tenderAmendment")) return "amendment";
  if (tags.includes("planning")) return "planned_notice";
  return null;
}

/** Pure filter+normalize over already-fetched releases (unit-testable). */
export function contractsFinderOpportunities(
  releases: CfRelease[],
  keywords: string[],
  today: string
): ContractsFinderOpportunity[] {
  const clean = Array.from(new Set(keywords.map(cleanKeyword).filter((k) => k.length >= 2))).slice(0, 10);
  const out: ContractsFinderOpportunity[] = [];
  for (const release of releases) {
    const category = categoryOf(release.tag ?? []);
    if (!category) continue;
    const tender = release.tender ?? {};
    const title = (tender.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    const deadline = tender.tenderPeriod?.endDate ? tender.tenderPeriod.endDate.slice(0, 10) : null;
    if (category === "active_notice" && deadline && deadline < today) continue;
    const buyer =
      (release.parties ?? []).find((party) => (party.roles ?? []).includes("buyer"))?.name ?? null;
    const description = (tender.description ?? "").replace(/\s+/g, " ").trim().slice(0, 1500);
    const cpvDescription = tender.classification?.description ?? null;
    const text = `${title} ${description} ${cpvDescription ?? ""} ${buyer ?? ""}`;
    if (clean.length && !keywordMatches(text, clean)) continue;
    out.push({
      id: release.id,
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

export type CfFeedEntry = {
  feedUrl: string;
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  organization?: string;
};

/** Normalize Contracts Finder opportunities into Smart feed entries. */
export function contractsFinderNoticesToEntries(notices: ContractsFinderOpportunity[]): CfFeedEntry[] {
  return notices.map((notice) => ({
    feedUrl: CF_SEARCH_URL,
    id: notice.id,
    title: notice.title,
    url: notice.url,
    published: notice.published ?? undefined,
    organization: notice.buyer ?? undefined,
    summary: [
      notice.buyer ? `Buyer: ${notice.buyer}` : null,
      "Location: United Kingdom",
      notice.cpvDescription ? `Industry: ${notice.cpvDescription}` : null,
      notice.category === "amendment" ? "Amendment to an active tender notice." : null,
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

async function fetchPage(url: string): Promise<CfResponse> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "AI-Lead-Generation discovery connector (open data)" },
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new ContractsFinderError("CF_UNREACHABLE", "Contracts Finder could not be reached.", 502);
  }
  if (!res.ok) {
    throw new ContractsFinderError("CF_FAILED", `Contracts Finder returned HTTP ${res.status}.`, 502);
  }
  const json = await res.json().catch(() => null);
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ContractsFinderError("CF_INVALID", "Contracts Finder returned an unexpected response shape.", 502);
  }
  return parsed.data;
}

function safeNextUrl(next: string | undefined): string | null {
  if (!next) return null;
  try {
    const url = new URL(next);
    if (url.protocol !== "https:" || url.hostname !== "www.contractsfinder.service.gov.uk") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Scan bounded recent Contracts Finder releases and return keyword-matched
 * active opportunities. Server-side keyword filtering is not supported by
 * the endpoint (verified live), so filtering is client-side and page count
 * is capped (max 5 pages of 100).
 */
export async function searchContractsFinder(params: {
  keywords: string[];
  limit?: number;
  maxPages?: number;
  today?: string;
}): Promise<{ total: number; scanned: number; query: string; notices: ContractsFinderOpportunity[] }> {
  const keywords = Array.from(
    new Set(params.keywords.map(cleanKeyword).filter((keyword) => keyword.length >= 2))
  ).slice(0, 10);
  if (!keywords.length) {
    throw new ContractsFinderError("NO_KEYWORDS", "At least one approved keyword is required.");
  }
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const maxPages = Math.min(CF_MAX_PAGES, Math.max(1, params.maxPages ?? 3));
  const today = params.today ?? new Date().toISOString().slice(0, 10);
  const releases: CfRelease[] = [];
  let url: string | null = `${CF_SEARCH_URL}?limit=100`;
  let scanned = 0;
  for (let page = 0; page < maxPages && url; page++) {
    const data = await fetchPage(url);
    scanned += data.releases.length;
    releases.push(...data.releases);
    url = safeNextUrl(data.links?.next);
  }
  const notices = contractsFinderOpportunities(releases, keywords, today).slice(0, limit);
  return { total: notices.length, scanned, query: keywords.join(" OR "), notices };
}
