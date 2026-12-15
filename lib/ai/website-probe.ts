/**
 * Website probe URL validation for local Lighthouse analysis (M03).
 *
 * Pure helpers shared by the enqueue API; the worker-side probe script
 * applies the same rules again before launching Chrome (defense in depth):
 * HTTPS only, no credentials in URL, no local/private hostnames, and IP
 * literals must be public addresses. DNS results are re-checked in the
 * probe against the same public-address rules before any load.
 */

export function isPublicIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const n = parts.map((p) => Number(p));
  if (n.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return false;
  const [a, b] = n;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // private 172.16.0.0/12
  if (a === 192 && b === 168) return false; // private
  if (a === 192 && b === 0) return false; // 192.0.0.0/24 special
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking 198.18.0.0/15
  if (a === 198 && b === 51 && n[2] === 100) return false; // documentation TEST-NET-2
  if (a === 203 && b === 0 && n[2] === 113) return false; // documentation TEST-NET-3
  if (a >= 224) return false; // multicast + reserved
  return true;
}

export function isPublicIp(ip: string): boolean {
  const text = ip.trim().toLowerCase();
  const v4 = text.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) return isPublicIpv4(text);
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const mapped = text.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPublicIpv4(mapped[1]);
  if (!text.includes(":")) return false;
  if (text === "::1" || text === "::") return false;
  const first = text.split(":")[0];
  if (["fe8", "fe9", "fea", "feb"].includes(first.slice(0, 3))) return false; // fe80::/10 link-local
  if (first.startsWith("fc") || first.startsWith("fd")) return false; // fc00::/7 unique-local
  if (first.startsWith("ff")) return false; // multicast
  if (text.startsWith("2001:db8")) return false; // documentation
  return /^[0-9a-f:]+$/.test(text);
}

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home", ".lan", ".intranet"];

export type WebsiteUrlValidation =
  | { ok: true; url: string; hostname: string }
  | { ok: false; code: string; message: string };

export function validateWebsiteUrl(input: unknown): WebsiteUrlValidation {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw || raw.length > 500) {
    return { ok: false, code: "INVALID_URL", message: "A public HTTPS website URL is required." };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, code: "INVALID_URL", message: "The website URL is not valid." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, code: "HTTPS_REQUIRED", message: "Only public HTTPS websites can be analyzed." };
  }
  if (url.username || url.password) {
    return { ok: false, code: "INVALID_URL", message: "URLs with embedded credentials are not allowed." };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, code: "INVALID_URL", message: "Only the standard HTTPS port is allowed." };
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || BLOCKED_HOST_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return { ok: false, code: "PRIVATE_HOST", message: "Local or private hostnames cannot be analyzed." };
  }
  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral && !isPublicIp(hostname)) {
    return { ok: false, code: "PRIVATE_ADDRESS", message: "Private or reserved IP addresses cannot be analyzed." };
  }
  return { ok: true, url: url.toString(), hostname };
}
