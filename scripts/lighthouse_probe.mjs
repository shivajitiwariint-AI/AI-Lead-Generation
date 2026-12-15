#!/usr/bin/env node
/**
 * Bounded local Lighthouse probe for the website.lighthouse worker job.
 *
 * Reads one JSON request {url, timeoutMs} from stdin, writes one JSON
 * response to stdout:
 *   {ok:true, result:{...observation}} or {ok:false, error:{code,message}}
 * A website that cannot be loaded is a genuine observation (available:false
 * inside an ok:true result), not a connector crash.
 *
 * Safety: HTTPS public URLs only (same rules as lib/ai/website-probe.ts,
 * duplicated here because the local worker is a plain Node script), DNS
 * answers must all be public addresses, Chrome runs headless with bounded
 * time and is always killed. No credentials, no uploads, no subrequest
 * interception beyond Chrome's own navigation to the requested site.
 *
 * `--validate` mode: reads the same JSON shape and returns only the
 * validation verdict (used by unit tests; performs no DNS or browsing
 * unless `resolve:true` is set).
 */
import { lookup } from "node:dns/promises";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

function isPublicIpv4(ip) {
  const n = ip.split(".").map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return false;
  const [a, b] = n;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && n[2] === 100) return false;
  if (a === 203 && b === 0 && n[2] === 113) return false;
  if (a >= 224) return false;
  return true;
}

function isPublicIp(ip) {
  const text = String(ip).trim().toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return isPublicIpv4(text);
  const mapped = text.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPublicIpv4(mapped[1]);
  if (!text.includes(":")) return false;
  if (text === "::1" || text === "::") return false;
  const first = text.split(":")[0];
  if (["fe8", "fe9", "fea", "feb"].includes(first.slice(0, 3))) return false;
  if (first.startsWith("fc") || first.startsWith("fd")) return false;
  if (first.startsWith("ff")) return false;
  if (text.startsWith("2001:db8")) return false;
  return /^[0-9a-f:]+$/.test(text);
}

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home", ".lan", ".intranet"];

function validateUrl(raw) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 500) {
    return { ok: false, code: "INVALID_URL", message: "A public HTTPS website URL is required." };
  }
  let url;
  try {
    url = new URL(raw.trim());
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
  if (!hostname || hostname === "localhost" || BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return { ok: false, code: "PRIVATE_HOST", message: "Local or private hostnames cannot be analyzed." };
  }
  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral && !isPublicIp(hostname)) {
    return { ok: false, code: "PRIVATE_ADDRESS", message: "Private or reserved IP addresses cannot be analyzed." };
  }
  return { ok: true, url: url.toString(), hostname };
}

async function assertDnsPublic(hostname) {
  let records;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, code: "DNS_FAILED", message: "The website hostname could not be resolved." };
  }
  if (!records?.length) {
    return { ok: false, code: "DNS_FAILED", message: "The website hostname could not be resolved." };
  }
  if (!records.every((r) => isPublicIp(r.address))) {
    return { ok: false, code: "PRIVATE_ADDRESS", message: "The hostname resolves to a non-public address; analysis blocked." };
  }
  return { ok: true, addresses: records.map((r) => r.address) };
}

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  try {
    const dirs = readdirSync(base).filter((n) => n.startsWith("chromium-")).sort().reverse();
    for (const dir of dirs) {
      for (const rel of ["chrome-win/chrome.exe", "chrome-win64/chrome.exe", "chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-linux/chrome"]) {
        const candidate = path.join(base, dir, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  } catch {
    /* fall through to chrome-launcher's own discovery */
  }
  return undefined;
}

const AUDIT_IDS = [
  "document-title",
  "meta-description",
  "viewport",
  "is-crawlable",
  "errors-in-console",
  "server-response-time",
  "largest-contentful-paint",
  "total-blocking-time",
  "cumulative-layout-shift",
  "render-blocking-resources",
];

function summarize(lhr) {
  const score = (id) => {
    const v = lhr.categories?.[id]?.score;
    return typeof v === "number" ? Math.round(v * 100) : null;
  };
  const numeric = (id) => {
    const v = lhr.audits?.[id]?.numericValue;
    return typeof v === "number" ? Math.round(v) : null;
  };
  const audits = AUDIT_IDS.flatMap((id) => {
    const audit = lhr.audits?.[id];
    if (!audit) return [];
    return [{
      id,
      title: String(audit.title ?? id).slice(0, 120),
      score: typeof audit.score === "number" ? Math.round(audit.score * 100) : null,
      displayValue: audit.displayValue ? String(audit.displayValue).slice(0, 120) : null,
    }];
  });
  return {
    finalUrl: String(lhr.finalDisplayedUrl ?? "").slice(0, 500),
    fetchedAt: String(lhr.fetchTime ?? new Date().toISOString()),
    formFactor: lhr.configSettings?.emulatedFormFactor ?? "mobile",
    scores: {
      performance: score("performance"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
      seo: score("seo"),
    },
    metrics: {
      lcpMs: numeric("largest-contentful-paint"),
      tbtMs: numeric("total-blocking-time"),
      clsMilli: typeof lhr.audits?.["cumulative-layout-shift"]?.numericValue === "number"
        ? Math.round(lhr.audits["cumulative-layout-shift"].numericValue * 1000)
        : null,
      ttfbMs: numeric("server-response-time"),
    },
    audits,
  };
}

async function main() {
  const raw = await new Promise((resolve) => {
    let data = "";
    process.stdin.on("data", (chunk) => { if (data.length < 100_000) data += chunk; });
    process.stdin.on("end", () => resolve(data));
  });
  let request;
  try {
    request = JSON.parse(raw || "{}");
  } catch {
    console.log(JSON.stringify({ ok: false, error: { code: "INVALID_JSON", message: "The request is not valid JSON" } }));
    return;
  }
  const validation = validateUrl(request.url);
  if (!validation.ok) {
    console.log(JSON.stringify({ ok: false, error: { code: validation.code, message: validation.message } }));
    return;
  }
  if (process.argv.includes("--validate") && !request.resolve) {
    console.log(JSON.stringify({ ok: true, mode: "validate", url: validation.url, hostname: validation.hostname }));
    return;
  }
  const timeoutMs = Number.isInteger(request.timeoutMs) && request.timeoutMs >= 5000 && request.timeoutMs <= 120000
    ? request.timeoutMs
    : 90000;
  const dns = await assertDnsPublic(validation.hostname);
  if (!dns.ok && !validation.hostname.match(/^\d{1,3}(\.\d{1,3}){3}$/) && !validation.hostname.includes(":")) {
    console.log(JSON.stringify({ ok: false, error: { code: dns.code, message: dns.message } }));
    return;
  }

  const started = Date.now();
  let chrome;
  try {
    const { default: lighthouse } = await import("lighthouse");
    const { launch } = await import("chrome-launcher");
    chrome = await launch({
      chromePath: findChrome(),
      chromeFlags: ["--headless", "--disable-gpu", "--no-first-run", "--disable-dev-shm-usage", "--no-sandbox"],
    });
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Lighthouse timed out after ${timeoutMs}ms`)), timeoutMs)
    );
    const run = lighthouse(validation.url, {
      port: chrome.port,
      output: "json",
      onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
      formFactor: "mobile",
      logLevel: "error",
    });
    const { lhr } = await Promise.race([run, timeout]);
    const summary = summarize(lhr);
    console.log(JSON.stringify({
      ok: true,
      result: {
        url: validation.url,
        available: true,
        https: true,
        ...summary,
        durationMs: Date.now() - started,
        observation: "Website observation only - not a confirmed buying requirement.",
      },
    }));
  } catch (err) {
    console.log(JSON.stringify({
      ok: true,
      result: {
        url: validation.url,
        available: false,
        https: true,
        finalUrl: validation.url,
        fetchedAt: new Date().toISOString(),
        scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
        metrics: { lcpMs: null, tbtMs: null, clsMilli: null, ttfbMs: null },
        audits: [],
        error: String(err?.message ?? err).slice(0, 300),
        durationMs: Date.now() - started,
        observation: "Website could not be loaded by the local browser; no performance claim is made.",
      },
    }));
  } finally {
    try { await chrome?.kill(); } catch { /* already gone */ }
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: { code: "PROBE_FAILED", message: String(err?.message ?? err).slice(0, 300) } }));
});
