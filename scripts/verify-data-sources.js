const crypto = require("crypto");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

function decryptSecret(encryptedBase64) {
  const key = Buffer.from(process.env.CREDENTIAL_ENCRYPTION_KEY.slice(0, 32), "utf8");
  const data = Buffer.from(encryptedBase64, "base64");
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

function sanitize(value, secret) {
  let text = String(value ?? "");
  if (secret) text = text.split(secret).join("[redacted]");
  text = text.replace(/([?&](?:key|api_key|access_token|token)=)[^&\s"]+/gi, "$1[redacted]");
  return text.replace(/\s+/g, " ").trim().slice(0, 400);
}

async function call(url, init = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, ms: Date.now() - started };
  } catch (err) {
    return { status: null, json: null, text: String(err.message || err), ms: Date.now() - started };
  }
}

async function probePlaces(key) {
  // Empty textQuery: Google validates the key / API enablement / billing
  // before rejecting the query, so a 400 proves the credential works
  // without performing (and billing) a real search.
  const r = await call("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.id",
    },
    body: JSON.stringify({ textQuery: "" }),
  });
  const err = r.json && r.json.error;
  return {
    http: r.status,
    ms: r.ms,
    providerStatus: err ? err.status : r.status === 200 ? "OK" : null,
    message: sanitize(err ? err.message : r.text, key),
    reasons: Array.isArray(err && err.details)
      ? err.details.map((d) => d && d.reason).filter(Boolean)
      : [],
    recommendation: reasonsToAction(err),
  };
}

function reasonsToAction(err) {
  const reasons = Array.isArray(err && err.details)
    ? err.details.map((d) => String(d && d.reason)).filter(Boolean)
    : [];
  if (!err) return null;
  if (reasons.includes("SERVICE_DISABLED")) return "Enable the Places API (New) for this Google Cloud project.";
  if (reasons.includes("API_KEY_INVALID")) return "The Google API key is invalid - create a new key.";
  if (reasons.some((x) => /REFERRER|IP_ADDRESS|SERVICE_BLOCKED|KEY_SERVICE/.test(x)))
    return "The key is restricted - allow the Places API (New) and the calling server IP (or remove application restrictions).";
  if (/billing/i.test(String(err.message))) return "Enable billing on the Google Cloud project.";
  if (/quota|rate limit/i.test(String(err.message))) return "Quota/rate limit hit - check Google Cloud quotas.";
  return null;
}

async function probePageSpeed(key) {
  const params = new URLSearchParams({
    url: "https://example.com",
    strategy: "desktop",
    category: "performance",
    key,
  });
  const r = await call(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`);
  const err = r.json && r.json.error;
  const score = r.json && r.json.lighthouseResult && r.json.lighthouseResult.categories && r.json.lighthouseResult.categories.performance
    ? r.json.lighthouseResult.categories.performance.score
    : null;
  return {
    http: r.status,
    ms: r.ms,
    message: sanitize(err ? err.message : score !== null ? `PSI ok, example.com performance score ${score}` : r.text, key),
    reasons: err && Array.isArray(err.errors) ? err.errors.map((e) => e && e.reason).filter(Boolean) : [],
  };
}

async function probeApollo(key) {
  const attempts = [
    "https://api.apollo.io/v1/auth/health",
    "https://api.apollo.io/api/v1/auth/health",
  ];
  let last = null;
  for (const url of attempts) {
    const r = await call(url, { method: "GET", headers: { "X-Api-Key": key, Accept: "application/json" } });
    last = { url, ...r };
    if (r.status !== 404) break;
  }
  const body = last.json || {};
  return {
    http: last.status,
    ms: last.ms,
    endpoint: new URL(last.url).pathname,
    message: sanitize(
      last.status === 200
        ? `Apollo auth ok${body.is_logged_in !== undefined ? ` (logged_in=${body.is_logged_in})` : ""}`
        : last.text,
      key
    ),
  };
}

async function probeHunter(key) {
  const params = new URLSearchParams({ api_key: key });
  const r = await call(`https://api.hunter.io/v2/account?${params}`);
  const data = r.json && r.json.data;
  const err = r.json && r.json.errors && r.json.errors[0];
  return {
    http: r.status,
    ms: r.ms,
    message: sanitize(
      data
        ? `Hunter account ok: plan=${data.plan_name ?? "?"}, credits=${JSON.stringify(data.requests ?? data.credits ?? {})}`
        : err
          ? `${err.code ?? "error"}: ${err.details ?? err.id ?? ""}`
          : r.text,
      key
    ),
  };
}

async function probeYouTube(key) {
  const r = await call(
    `https://www.googleapis.com/youtube/v3/i18nRegions?part=snippet&hl=en&key=${encodeURIComponent(key)}`
  );
  const err = r.json && r.json.error;
  return { http: r.status, ms: r.ms, message: sanitize(err ? `${err.status}: ${err.message}` : "YouTube Data API ok", key), reasons: err && err.errors ? err.errors.map((e) => e.reason) : [] };
}

async function probeX(key) {
  const r = await call("https://api.twitter.com/2/usage/tweets", {
    headers: { Authorization: `Bearer ${key}` },
  });
  const err = r.json && (r.json.errors ? r.json.errors[0] : r.json.title ? r.json : null);
  return { http: r.status, ms: r.ms, message: sanitize(err ? String(err.detail || err.message || err.title) : "X API ok", key) };
}

async function probeReddit(id, secret) {
  const basic = Buffer.from(`${id}:${secret}`).toString("base64");
  const r = await call("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "AILeadGen/1.0" },
    body: "grant_type=client_credentials",
  });
  return {
    http: r.status,
    ms: r.ms,
    message: sanitize(r.json && r.json.access_token ? "Reddit OAuth ok" : r.text, r.json && r.json.access_token ? "" : `${id}:${secret}`),
  };
}

const PROBES = {
  google_places: (s) => probePlaces(s),
  pagespeed: (s) => probePageSpeed(s),
  apollo: (s) => probeApollo(s),
  hunter: (s) => probeHunter(s),
  email_verifier: (s) => probeHunter(s),
  youtube: (s) => probeYouTube(s),
  x: (s) => probeX(s),
  reddit: (s, sec) => probeReddit(s, sec),
};

(async () => {
  const rows = await p.dataSourceCredential.findMany({
    orderBy: [{ tenantId: "asc" }, { providerKey: "asc" }],
  });
  console.log("stored credential rows (no secrets):");
  for (const row of rows) {
    console.log(`  ${row.providerKey} @ ${row.tenantId} · ****${row.lastFour} · enabled=${row.enabled} · v${row.keyVersion}`);
  }

  const platform = rows.filter((r) => r.tenantId === "platform");
  console.log("\nconnectivity (platform keys):");
  for (const row of platform) {
    const probe = PROBES[row.providerKey];
    if (!probe) {
      console.log(`- ${row.providerKey}: no non-chargeable probe implemented (skipped)`);
      continue;
    }
    let secret = null;
    let secondary = null;
    try {
      secret = decryptSecret(row.encryptedSecret);
      secondary = row.encryptedSecondary ? decryptSecret(row.encryptedSecondary) : null;
    } catch (err) {
      console.log(`- ${row.providerKey}: DECRYPT_FAILED (${sanitize(err.message)})`);
      continue;
    }
    const result = await probe(secret, secondary);
    console.log(`- ${row.providerKey}:`, JSON.stringify({ ...result, reasons: result.reasons && result.reasons.length ? result.reasons : undefined }, null, 0));
  }

  await p.$disconnect();
})().catch((err) => {
  console.error("probe failed:", err.message);
  process.exit(1);
});
