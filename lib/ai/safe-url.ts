import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";

/**
 * SSRF-safe retrieval for owner-authorized public requirement URLs.
 *
 * HTTPS only, no credentials/IP literals/local hostnames, every DNS answer is
 * checked against private ranges, redirects are re-validated (max 3), and the
 * response is capped in time and bytes. The caller must pass an explicit
 * authorization confirmation; nothing is fetched implicitly.
 */

export const MAX_URL_RESPONSE_BYTES = 2 * 1024 * 1024;
export const URL_FETCH_TIMEOUT_MS = 12_000;

export class SafeUrlError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? parts
    : null;
}

export function isPrivateIp(ip: string): boolean {
  const value = String(ip ?? "").trim().toLowerCase();
  if (!value) return true;
  if (value === "::1" || value === "::" || value === "0:0:0:0:0:0:0:1") return true;
  if (value.startsWith("::ffff:")) {
    const mapped = value.slice(7);
    return ipv4Parts(mapped) ? isPrivateIp(mapped) : true;
  }
  if (value.includes(":")) {
    if (value.startsWith("fc") || value.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(value)) return true;
    if (value.startsWith("2001:db8")) return true;
    if (value.startsWith("ff")) return true;
    return false;
  }
  const parts = ipv4Parts(value);
  if (!parts) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function validateHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    throw new SafeUrlError("INVALID_URL", "Enter a complete HTTPS URL.");
  }
  if (url.protocol !== "https:") throw new SafeUrlError("HTTPS_REQUIRED", "Only HTTPS URLs can be imported.");
  if (url.username || url.password) {
    throw new SafeUrlError("CREDENTIALS_BLOCKED", "URLs with embedded credentials are blocked.");
  }
  if (url.port && url.port !== "443") throw new SafeUrlError("PORT_BLOCKED", "Only the standard HTTPS port is allowed.");
  if (url.hash) url.hash = "";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 253 || !host.includes(".")) {
    throw new SafeUrlError("HOST_BLOCKED", "Use a public fully-qualified hostname.");
  }
  if (
    /(^|\.)(localhost|local|internal|localdomain|home|lan|test|invalid|example)$/i.test(host) ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
    host.includes(":")
  ) {
    throw new SafeUrlError("HOST_BLOCKED", "Private, local and IP-literal hosts are blocked.");
  }
  if (url.href.length > 1000) throw new SafeUrlError("URL_TOO_LONG", "The URL is too long.");
  return url;
}

export async function assertPublicHost(
  hostname: string,
  resolver: (host: string) => Promise<LookupAddress[]> = (host) => lookup(host, { all: true, verbatim: true })
): Promise<string[]> {
  let addresses: LookupAddress[];
  try {
    addresses = await resolver(hostname);
  } catch {
    throw new SafeUrlError("DNS_FAILED", "The source hostname could not be resolved.", 422);
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new SafeUrlError("DNS_FAILED", "The source hostname did not resolve.", 422);
  }
  for (const entry of addresses) {
    if (!entry?.address || isPrivateIp(entry.address)) {
      throw new SafeUrlError("PRIVATE_ADDRESS", "The source resolves to a private or reserved address.", 403);
    }
  }
  return addresses.map((entry) => entry.address);
}

function decodeEntities(value: string): string {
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

/** Convert fetched HTML to readable text without executing scripts. */
export function htmlToText(html: string): string {
  return decodeEntities(
    String(html ?? "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|header|footer)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim()
    .slice(0, 50_000);
}

export interface FetchedSource {
  text: string;
  /** Unmodified response body (UTF-8), used by structured feed parsers. */
  raw: string;
  finalUrl: string;
  contentType: string;
  bytes: number;
  warnings: string[];
}

const ALLOWED_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/pdf",
  "text/xml",
  "application/xml",
  "application/rss+xml",
  "application/atom+xml",
  "application/feed+json",
  "application/json",
];

export async function fetchAuthorizedSource(params: {
  url: string;
  authorized: true;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
  resolver?: (host: string) => Promise<LookupAddress[]>;
}): Promise<FetchedSource> {
  if (params.authorized !== true) {
    throw new SafeUrlError("AUTHORIZATION_REQUIRED", "Confirm you are authorized to retrieve this source.", 403);
  }
  const doFetch = params.fetchImpl ?? fetch;
  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? URL_FETCH_TIMEOUT_MS, 1000), 20_000);
  const maxBytes = Math.min(Math.max(params.maxBytes ?? MAX_URL_RESPONSE_BYTES, 1024), MAX_URL_RESPONSE_BYTES);
  const maxRedirects = Math.min(Math.max(params.maxRedirects ?? 3, 0), 5);
  let current = validateHttpsUrl(params.url);
  const warnings: string[] = [];

  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    await assertPublicHost(current.hostname, params.resolver);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await doFetch(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Medhavya-Evidence-Import/1.0 (owner-authorized; no crawling)",
          Accept:
            "text/html,text/plain,application/pdf,application/rss+xml,application/atom+xml,application/feed+json,application/json;q=0.9",
        },
      });
    } catch (error) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        throw new SafeUrlError("TIMEOUT", "The source did not respond in time.", 504);
      }
      throw new SafeUrlError("FETCH_FAILED", "The source could not be retrieved.", 502);
    }
    clearTimeout(timer);

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new SafeUrlError("REDIRECT_BLOCKED", "The source returned an invalid redirect.", 502);
      if (redirect === maxRedirects) throw new SafeUrlError("REDIRECT_LIMIT", "Too many redirects.", 502);
      current = validateHttpsUrl(new URL(location, current).href);
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SafeUrlError("HTTP_ERROR", `The source returned HTTP ${response.status}.`, 502);
    }
    const contentType = String(response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.includes(contentType)) {
      throw new SafeUrlError("UNSUPPORTED_TYPE", `Unsupported source content type: ${contentType || "unknown"}.`, 415);
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > maxBytes) throw new SafeUrlError("TOO_LARGE", "The source response is too large.", 413);
    const reader = response.body?.getReader();
    if (!reader) throw new SafeUrlError("EMPTY_RESPONSE", "The source returned no content.", 422);
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SafeUrlError("TOO_LARGE", "The source response is too large.", 413);
      }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
    let text = "";
    const raw = bytes.toString("utf8");
    if (contentType === "application/pdf") {
      const { extractDocumentText } = await import("@/lib/ai/document-text");
      const result = extractDocumentText({ bytes, filename: "source.pdf", mime: "application/pdf" });
      text = result.text;
      warnings.push(...result.warnings);
    } else if (contentType.includes("html") || contentType.includes("xml")) {
      text = htmlToText(raw);
    } else {
      text = raw.trim().slice(0, 50_000);
    }
    if (!text) warnings.push("No readable text was found at this URL; enter the details manually.");
    return { text, raw, finalUrl: current.href, contentType, bytes: bytes.length, warnings };
  }
  throw new SafeUrlError("REDIRECT_LIMIT", "Too many redirects.", 502);
}
