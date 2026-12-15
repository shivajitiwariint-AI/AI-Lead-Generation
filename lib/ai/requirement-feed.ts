import { htmlToText, validateHttpsUrl } from "@/lib/ai/safe-url";

/**
 * Parse owner-authorized requirement feeds (RSS 2.0, Atom, JSON Feed).
 *
 * Feed content is untrusted: HTML is stripped, scripts are removed, lengths
 * are capped and only public HTTPS entry links are kept. Nothing is fetched,
 * saved or approved here.
 */

export const MAX_FEED_ENTRIES = 50;
const MAX_FEED_CHARS = 2 * 1024 * 1024;

export class FeedError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 422) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface RequirementFeedEntry {
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  feedUrl: string;
  /** Buyer/procuring organization supplied by structured feed metadata. */
  organization?: string;
}

export interface RequirementFeedParse {
  format: "rss" | "atom" | "json";
  entries: RequirementFeedEntry[];
  skipped: number;
}

function decode(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function tag(block: string, names: string[]): string {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
    if (match) {
      const cdata = match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1");
      return htmlToText(decode(cdata)).trim();
    }
  }
  return "";
}

function atomHref(block: string): string {
  const links = Array.from(block.matchAll(/<link\b([^>]*)\/?>/gi)).map((match) => match[1]);
  const preferred =
    links.find((attrs) => /rel\s*=\s*["']alternate["']/i.test(attrs)) ?? links.find((attrs) => /href\s*=/i.test(attrs));
  const href = preferred?.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
  return href ? decode(href).trim() : "";
}

function isoDate(value: string): string | undefined {
  const direct = /^\s*(\d{4}-\d{2}-\d{2})/.exec(value)?.[1];
  if (direct) return direct;
  const time = Date.parse(value);
  if (Number.isNaN(time)) return undefined;
  const date = new Date(time);
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) return undefined;
  return date.toISOString().slice(0, 10);
}

function safeEntryUrl(value: string): string | null {
  try {
    return validateHttpsUrl(value).href;
  } catch {
    return null;
  }
}

function clean(value: string, limit: number): string {
  return htmlToText(value).replace(/\s+/g, " ").trim().slice(0, limit);
}

function finish(
  format: RequirementFeedParse["format"],
  rawEntries: Array<{ title: string; url: string; summary: string; published?: string; id?: string; organization?: string }>,
  feedUrl: string
): RequirementFeedParse {
  const entries: RequirementFeedEntry[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (let index = 0; index < rawEntries.length; index++) {
    const raw = rawEntries[index];
    const url = safeEntryUrl(raw.url);
    const title = clean(raw.title, 300);
    if (!url || title.length < 3) {
      skipped++;
      continue;
    }
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    entries.push({
      id: clean(raw.id ?? "", 200) || key,
      title,
      url,
      summary: clean(raw.summary || raw.title, 2000),
      published: raw.published ? isoDate(raw.published) : undefined,
      feedUrl,
      organization: clean(raw.organization ?? "", 200) || undefined,
    });
    if (entries.length >= MAX_FEED_ENTRIES) {
      skipped += rawEntries.length - index - 1;
      break;
    }
  }
  return { format, entries, skipped };
}

function parseJson(raw: string, feedUrl: string): RequirementFeedParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new FeedError("INVALID_FEED", "The JSON feed could not be parsed.");
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { items?: unknown }).items)) {
    throw new FeedError("INVALID_FEED", "The JSON feed does not contain an items array.");
  }
  const items = (parsed as { items: unknown[] }).items.slice(0, MAX_FEED_ENTRIES * 2);
  const rawEntries = items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const direct = text(row.url) || text(row.external_url);
    const id = text(row.id);
    const url = direct || (/^https:\/\//i.test(id) ? id : "");
    return [
      {
        id,
        title: text(row.title),
        url,
        summary: text(row.summary) || text(row.content_text) || text(row.content_html),
        published: text(row.date_published) || text(row.date_modified),
        organization:
          text(row.organization) ||
          text(row.organization_name) ||
          text(row.buyer) ||
          text(row.department) ||
          text(row.issuer),
      },
    ];
  });
  return finish("json", rawEntries, feedUrl);
}

function parseXml(raw: string, feedUrl: string): RequirementFeedParse {
  const isAtom = /<feed\b/i.test(raw) && !/<rss\b|<rdf:RDF/i.test(raw);
  const format = isAtom ? "atom" : "rss";
  const blocks = Array.from(raw.matchAll(isAtom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi));
  if (!blocks.length) throw new FeedError("INVALID_FEED", "No RSS or Atom entries were found in this feed.");
  const rawEntries = blocks.map((match) => {
    const block = match[1];
    const link = isAtom
      ? atomHref(block)
      : tag(block, ["link"]) || atomHref(block);
    return {
      id: tag(block, ["guid", "id"]),
      title: tag(block, ["title"]),
      url: link,
      summary: tag(block, ["description", "summary", "content:encoded", "content"]),
      published: tag(block, ["pubDate", "published", "updated", "dc:date"]),
      // Only explicitly buyer-shaped metadata; never the feed's own publisher.
      organization: tag(block, [
        "organization",
        "organisation",
        "buyer",
        "buyer-name",
        "procuring-entity",
        "procuringentity",
        "procuring-authority",
        "department",
        "issuer",
      ]),
    };
  });
  return finish(format, rawEntries, feedUrl);
}

export function parseRequirementFeed(
  raw: string,
  contentType: string,
  feedUrl: string
): RequirementFeedParse {
  const body = String(raw ?? "").replace(/^\uFEFF/, "").trim();
  if (!body) throw new FeedError("EMPTY_FEED", "The feed returned no content.");
  if (body.length > MAX_FEED_CHARS) throw new FeedError("FEED_TOO_LARGE", "The feed is too large.", 413);
  const type = contentType.toLowerCase();
  if (type.includes("json") || body.startsWith("{") || body.startsWith("[")) {
    return parseJson(body, feedUrl);
  }
  if (body.startsWith("<")) return parseXml(body, feedUrl);
  throw new FeedError("UNSUPPORTED_FEED", "Only RSS, Atom and JSON feeds are supported.", 415);
}
