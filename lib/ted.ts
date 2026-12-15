import { z } from "zod";

/**
 * EU TED Search API connector.
 *
 * The Search API is openly accessible (no authentication) per the official
 * documentation: POST https://api.ted.europa.eu/v3/notices/search. This module
 * builds expert queries from approved business keywords, validates the
 * response and normalizes notices into the platform's opportunity shape.
 * It never fetches notice documents or entry links.
 */

export const TED_SEARCH_URL = "https://api.ted.europa.eu/v3/notices/search";
export const TED_MAX_LIMIT = 50;
export const TED_ATTRIBUTION = "Publications Office of the European Union - TED";

const langMap = z.record(z.string(), z.union([z.string(), z.array(z.string())]));
const noticeSchema = z
  .object({
    "publication-number": z.string().min(1).max(40),
    "notice-title": z.record(z.string(), z.string()).optional(),
    "buyer-name": z.record(z.string(), z.array(z.string())).optional(),
    "buyer-country": z.array(z.string()).optional(),
    "publication-date": z.string().optional(),
    "deadline-date-lot": z.union([z.string(), z.array(z.string())]).optional(),
    "classification-cpv": z.array(z.string()).optional(),
    "notice-type": z.string().optional(),
    links: z.record(z.string(), z.union([z.string(), langMap])).optional(),
  })
  .passthrough();
const responseSchema = z
  .object({
    notices: z.array(noticeSchema),
    totalNoticeCount: z.number().int().nonnegative().optional(),
  })
  .passthrough();

export type TedOpportunity = {
  id: string;
  title: string;
  buyer: string | null;
  buyerCountry: string | null;
  published: string | null;
  deadline: string | null;
  cpvCodes: string[];
  noticeType: string;
  category: "active_notice" | "award" | "corrigendum" | "other";
  url: string;
};

export class TedError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const cleanKeyword = (value: string) =>
  String(value ?? "")
    .replace(/["()\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);

/** Expert query built only from approved business keywords and optional CPV. */
export function tedExpertQuery(params: {
  keywords: string[];
  cpvCodes?: string[];
  from?: string;
  to?: string;
}): string {
  const keywords = Array.from(
    new Set(params.keywords.map(cleanKeyword).filter((keyword) => keyword.length >= 2))
  ).slice(0, 10);
  if (!keywords.length) throw new TedError("NO_KEYWORDS", "At least one approved keyword is required.");
  const clauses = [`FT ~ (${keywords.map((keyword) => `"${keyword}"`).join(" OR ")})`];
  const cpv = Array.from(new Set((params.cpvCodes ?? []).filter((code) => /^\d{2,8}$/.test(code)))).slice(0, 10);
  if (cpv.length) clauses.push(`classification-cpv IN (${cpv.join(" ")})`);
  const date = (value?: string) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replace(/-/g, "") : null);
  const from = date(params.from);
  const to = date(params.to);
  if (from) clauses.push(`PD >= ${from}`);
  if (to) clauses.push(`PD <= ${to}`);
  return clauses.join(" AND ");
}

function categoryOf(noticeType: string): TedOpportunity["category"] {
  const type = noticeType.toLowerCase();
  if (/award|\bcan-/.test(type)) return "award";
  if (/corr/.test(type)) return "corrigendum";
  if (/^cn-|^pin|^veat/.test(type)) return "active_notice";
  return "other";
}

const firstTitle = (titles?: Record<string, string>) =>
  titles?.eng ?? Object.values(titles ?? {})[0] ?? "";

const firstBuyer = (buyers?: Record<string, string[]>) =>
  buyers?.eng?.[0] ?? Object.values(buyers ?? {})[0]?.[0] ?? null;

const dateOnly = (value?: string | string[]) => {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return match ? match[1] : raw.slice(0, 40);
};

export function normalizeTedNotice(raw: z.infer<typeof noticeSchema>): TedOpportunity {
  const id = raw["publication-number"];
  const links = raw.links ?? {};
  const html = links.html;
  const htmlUrl =
    typeof html === "string"
      ? html
      : html && typeof html === "object"
        ? (html.ENG ?? html.MUL ?? Object.values(html)[0])
        : undefined;
  const noticeType = raw["notice-type"] ?? "";
  return {
    id,
    title: firstTitle(raw["notice-title"]) || `TED notice ${id}`,
    buyer: firstBuyer(raw["buyer-name"]),
    buyerCountry: raw["buyer-country"]?.[0] ?? null,
    published: dateOnly(raw["publication-date"]),
    deadline: dateOnly(raw["deadline-date-lot"]),
    cpvCodes: Array.from(new Set(raw["classification-cpv"] ?? [])).slice(0, 20),
    noticeType,
    category: categoryOf(noticeType),
    url: typeof htmlUrl === "string" ? htmlUrl : `https://ted.europa.eu/en/notice/${id}`,
  };
}

export type TedDiscoveryEntry = {
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  feedUrl: string;
  organization?: string;
};

/**
 * Normalize TED notices into the existing discovery entry shape. Only facts
 * present in the notice are copied; the buyer country is labelled as a
 * location because that is exactly what the notice states.
 */
export function tedNoticesToEntries(notices: TedOpportunity[]): TedDiscoveryEntry[] {
  return notices.map((notice) => ({
    id: `ted-${notice.id}`,
    title: notice.title.slice(0, 300),
    url: notice.url,
    summary: [
      notice.buyer ? `Buyer: ${notice.buyer}` : null,
      notice.buyerCountry ? `Location: ${notice.buyerCountry}` : null,
      notice.deadline ? `Closing date: ${notice.deadline}` : null,
      `TED notice ${notice.id}${notice.cpvCodes.length ? ` · CPV ${notice.cpvCodes.slice(0, 5).join(", ")}` : ""}`,
      notice.title,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
    published: notice.published ?? undefined,
    feedUrl: TED_SEARCH_URL,
    organization: notice.buyer ?? undefined,
  }));
}

export async function searchTedNotices(params: {
  keywords: string[];
  cpvCodes?: string[];
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  activeOnly?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ query: string; total: number; notices: TedOpportunity[] }> {
  const query = tedExpertQuery(params);
  const limit = Math.min(Math.max(params.limit ?? 20, 1), TED_MAX_LIMIT);
  const page = Math.max(params.page ?? 1, 1);
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(TED_SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "Medhavya-Requirement-Search/1.0 (official open API)",
    },
    body: JSON.stringify({
      query,
      fields: [
        "publication-number",
        "notice-title",
        "buyer-name",
        "buyer-country",
        "publication-date",
        "deadline-date-lot",
        "notice-type",
        "classification-cpv",
        "links",
      ],
      page,
      limit,
      ...(params.activeOnly === false ? {} : { scope: "ACTIVE" }),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new TedError(
      "TED_UNAVAILABLE",
      `TED returned HTTP ${res.status}. Try again later.`,
      502
    );
  }
  const text = await res.text();
  if (text.length > 4 * 1024 * 1024) throw new TedError("TED_TOO_LARGE", "TED response was too large.", 502);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new TedError("TED_INVALID", "TED returned an unreadable response.", 502);
  }
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) throw new TedError("TED_INVALID", "TED returned an unexpected response shape.", 502);
  return {
    query,
    total: parsed.data.totalNoticeCount ?? parsed.data.notices.length,
    notices: parsed.data.notices.map(normalizeTedNotice),
  };
}
