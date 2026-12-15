/**
 * CanadaBuys open tender notices connector (official open data).
 *
 * Source (verified live 2026-12-15): the Government of Canada open-data CSV
 * "Open tender notices" published via open.canada.ca / CanadaBuys:
 *   https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv
 * (~7 MB bilingual CSV, updated by the source; no value column exists, so
 * estimated values are reported as unknown rather than invented.)
 *
 * Only organization-level English fields are selected. Personal contact
 * columns present in the file (contact name/email/phone) are never read
 * into opportunities or returned by the API.
 */

export const CA_OPEN_TENDERS_URL =
  "https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv";
export const CA_ATTRIBUTION = "Government of Canada - CanadaBuys open data (Open Government Licence - Canada)";
const MAX_BYTES = 16 * 1024 * 1024;

export class CanadaBuysError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export type CanadaBuysOpportunity = {
  id: string;
  title: string;
  buyer: string | null;
  buyerCountry: string;
  published: string | null;
  deadline: string | null;
  /** The open CSV has no value column; always null (never invented). */
  value: null;
  currency: null;
  classification: string | null;
  region: string | null;
  noticeType: string | null;
  description: string;
  category: "active_notice";
  url: string;
};

/** Minimal RFC-4180 CSV parser (quoted fields, embedded commas/newlines). */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...data] = rows.filter((r) => r.length > 1 || (r[0] ?? "").trim() !== "");
  if (!header) return [];
  const names = header.map((h) => h.replace(/^"|"$/g, "").trim());
  return data.map((r) => {
    const out: Record<string, string> = {};
    names.forEach((name, idx) => {
      out[name] = r[idx] ?? "";
    });
    return out;
  });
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

/**
 * Pure filter+normalize over parsed CSV rows. Only English organization
 * fields are read; contact columns are ignored entirely.
 */
export function canadaBuysOpportunities(
  rows: Record<string, string>[],
  keywords: string[],
  today: string
): CanadaBuysOpportunity[] {
  const clean = Array.from(new Set(keywords.map(cleanKeyword).filter((k) => k.length >= 2))).slice(0, 10);
  const out: CanadaBuysOpportunity[] = [];
  for (const row of rows) {
    const status = (row["tenderStatus-appelOffresStatut-eng"] ?? "").trim();
    if (status && status.toLowerCase() !== "open") continue;
    const title = (row["title-titre-eng"] ?? "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    const deadlineRaw = (row["tenderClosingDate-appelOffresDateCloture"] ?? "").trim();
    const deadline = deadlineRaw ? deadlineRaw.slice(0, 10) : null;
    if (deadline && deadline < today) continue;
    const buyer = (row["contractingEntityName-nomEntitContractante-eng"] ?? "").trim() || null;
    // Tender descriptions are free text and occasionally embed personal
    // email addresses; redact them - only organization-level data is kept.
    const description = (row["tenderDescription-descriptionAppelOffres-eng"] ?? "")
      .replace(/\S+@\S+/g, "[redacted]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1500);
    const classification =
      (row["gsinDescription-nibsDescription-eng"] ?? "").trim() ||
      (row["unspscDescription-eng"] ?? "").trim() ||
      null;
    const text = `${title} ${description} ${classification ?? ""} ${buyer ?? ""}`;
    if (clean.length && !keywordMatches(text, clean)) continue;
    const url = (row["noticeURL-URLavis-eng"] ?? "").trim();
    out.push({
      id: (row["referenceNumber-numeroReference"] ?? "").trim() || title,
      title: title.slice(0, 300),
      buyer,
      buyerCountry: "CA",
      published: (row["publicationDate-datePublication"] ?? "").trim().slice(0, 10) || null,
      deadline,
      value: null,
      currency: null,
      classification,
      region: (row["regionsOfOpportunity-regionAppelOffres-eng"] ?? "").trim() || null,
      noticeType: (row["noticeType-avisType-eng"] ?? "").trim() || null,
      description,
      category: "active_notice",
      url: /^https:\/\//i.test(url) ? url : "https://canadabuys.canada.ca/en/tender-opportunities",
    });
  }
  return out;
}

/** Parse a CanadaBuys open-tenders CSV body and filter by keywords. */
export function parseCanadaBuysCsv(
  text: string,
  keywords: string[],
  today: string
): CanadaBuysOpportunity[] {
  return canadaBuysOpportunities(parseCsv(text), keywords, today);
}

export type CaFeedEntry = {
  feedUrl: string;
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  organization?: string;
};

/** Normalize CanadaBuys opportunities into Smart feed entries. */
export function canadaBuysNoticesToEntries(notices: CanadaBuysOpportunity[]): CaFeedEntry[] {
  return notices.map((notice) => ({
    feedUrl: CA_OPEN_TENDERS_URL,
    id: notice.id,
    title: notice.title,
    url: notice.url,
    published: notice.published ?? undefined,
    organization: notice.buyer ?? undefined,
    summary: [
      notice.buyer ? `Buyer: ${notice.buyer}` : null,
      notice.region ? `Location: ${notice.region}, Canada` : "Location: Canada",
      notice.classification ? `Industry: ${notice.classification}` : null,
      notice.noticeType ? `Notice type: ${notice.noticeType}` : null,
      notice.description || notice.title,
      notice.deadline ? `Closing date: ${notice.deadline}` : null,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
  }));
}

/**
 * Download the official open-tenders CSV (bounded size/timeout), parse it,
 * and return keyword-matched open notices. The file has no value column;
 * values stay null rather than being invented.
 */
export async function searchCanadaBuys(params: {
  keywords: string[];
  limit?: number;
  today?: string;
}): Promise<{ total: number; scanned: number; query: string; notices: CanadaBuysOpportunity[] }> {
  const keywords = Array.from(
    new Set(params.keywords.map(cleanKeyword).filter((keyword) => keyword.length >= 2))
  ).slice(0, 10);
  if (!keywords.length) {
    throw new CanadaBuysError("NO_KEYWORDS", "At least one approved keyword is required.");
  }
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const today = params.today ?? new Date().toISOString().slice(0, 10);
  let text: string;
  try {
    const res = await fetch(CA_OPEN_TENDERS_URL, {
      headers: { Accept: "text/csv", "User-Agent": "AI-Lead-Generation discovery connector (open data)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new CanadaBuysError("CA_FAILED", `CanadaBuys returned HTTP ${res.status}.`, 502);
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      throw new CanadaBuysError("CA_TOO_LARGE", "CanadaBuys open-tenders file exceeded the size bound.", 502);
    }
    text = new TextDecoder("utf-8").decode(buf);
  } catch (error) {
    if (error instanceof CanadaBuysError) throw error;
    throw new CanadaBuysError("CA_UNREACHABLE", "CanadaBuys could not be reached.", 502);
  }
  const rows = parseCsv(text);
  const notices = canadaBuysOpportunities(rows, keywords, today).slice(0, limit);
  return { total: notices.length, scanned: rows.length, query: keywords.join(" OR "), notices };
}
