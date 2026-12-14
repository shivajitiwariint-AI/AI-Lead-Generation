import {
  classifyHttpFailure,
  isIntegrationStatus,
  type HttpFailureClassification,
  type IntegrationStatus,
} from "@/lib/integration-status";

/**
 * Data-source connectivity probes (Master additional requirement).
 *
 * A saved API key is NOT a connection. Each probe performs the smallest
 * authorized request that proves (or disproves) the credential, and reports:
 * status, HTTP status, a sanitized provider message, quota when the provider
 * returns it, and a recommended resolution.
 *
 * No billable request is made:
 *  - Google Places (New): Text Search Essentials (IDs Only), one record.
 *  - Apollo: the free auth-health endpoint (no people/company search).
 *  - Hunter: the free account endpoint (shows plan and remaining credits).
 *  - PageSpeed / YouTube: free endpoints.
 *  - X / Reddit / TikTok: read-only identity/usage endpoints.
 *
 * Secrets are never returned: messages are sanitized before they leave here.
 */

export { classifyHttpFailure };
export type DataSourceConnectionStatus = IntegrationStatus;

export interface DataSourceProbeResult {
  status: DataSourceConnectionStatus;  httpStatus: number | null;
  /** Sanitized - never contains the key or a token. */
  message: string;
  quota: Record<string, number | string | null> | null;
  recommendation: string | null;
  latencyMs: number;
  testedAt: string;
  /** True only if a probe could ever incur provider cost (all current: false). */
  billableCall: false;
}

export interface ProviderErrorShape {
  status?: string | null;
  message?: string | null;
  reasons?: string[];
}

/** Remove the secret, token-like query values and control characters. */
export function sanitizeProviderMessage(
  value: unknown,
  secret?: string | null
): string {
  let text = String(value ?? "");
  if (secret) text = text.split(secret).join("[redacted]");
  text = text
    .replace(/([?&](?:key|api_key|access_token|token|client_secret)=)[^&\s"]+/gi, "$1[redacted]")
    .replace(/\b(?:sk|key|tok)[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/[\u0000-\u001f]+/g, " ");
  return text.replace(/\s+/g, " ").trim().slice(0, 400);
}

interface ProbeContext {
  secret: string;
  secondary: string | null;
  fetchImpl: typeof fetch;
  now: Date;
}

interface RawCall {
  httpStatus: number | null;
  json: any;
  text: string;
  latencyMs: number;
  networkError: string | null;
}

async function call(
  ctx: ProbeContext,
  url: string,
  init?: RequestInit,
  timeoutMs = 20000
): Promise<RawCall> {
  const started = Date.now();
  try {
    const res = await ctx.fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { httpStatus: res.status, json, text, latencyMs: Date.now() - started, networkError: null };
  } catch (err: any) {
    return {
      httpStatus: null,
      json: null,
      text: "",
      latencyMs: Date.now() - started,
      networkError: String(err?.message ?? err),
    };
  }
}

function finish(
  ctx: ProbeContext,
  raw: RawCall,
  outcome: Omit<DataSourceProbeResult, "latencyMs" | "testedAt" | "billableCall" | "httpStatus" | "message"> & {
    message: string;
  }
): DataSourceProbeResult {
  return {
    ...outcome,
    httpStatus: raw.httpStatus,
    message: sanitizeProviderMessage(outcome.message, ctx.secret),
    latencyMs: raw.latencyMs,
    testedAt: ctx.now.toISOString(),
    billableCall: false,
  };
}

function networkFailure(ctx: ProbeContext, raw: RawCall): DataSourceProbeResult {
  return finish(ctx, raw, {
    status: "CONNECTION_FAILED",
    message: `Could not reach the provider: ${raw.networkError ?? "network error"}`,
    quota: null,
    recommendation: "Check network/DNS from the server and the provider status page, then retry.",
  });
}

// ------------------------------ probes ------------------------------

async function probeGooglePlaces(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const raw = await call(ctx, "https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": ctx.secret,
      "X-Goog-FieldMask": "places.id",
    },
    // Keep the mask IDs-only. Adding details can change the billing SKU.
    body: JSON.stringify({ textQuery: "India Gate New Delhi", pageSize: 1 }),
  });
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);

  const error = raw.json?.error;
  if (raw.httpStatus === 200 && !error && raw.json?.places?.[0]?.id) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message:
        "Places returned an ID. Business details and their quota remain untested.",
      quota: null,
      recommendation: null,
    });
  }
  const reasons: string[] = Array.isArray(error?.details)
    ? error.details.map((d: any) => String(d?.reason ?? "")).filter(Boolean)
    : [];
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerStatus: error?.status,
    providerMessage: error?.message,
    reasons,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: `Places HTTP ${raw.httpStatus}${
      reasons.length ? ` (${reasons.filter(r => /^[A-Z_]{3,64}$/.test(r)).join(", ")})` : ""
    }`,
    quota: null,
    recommendation:
      classified.status === "PERMISSION_DENIED"
        ? "In Google Cloud Console enable Places API (New), allow it in this key's API restrictions, and confirm billing."
        : classified.recommendation,
  });
}

async function probePageSpeed(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const params = new URLSearchParams({
    url: "https://example.com",
    strategy: "desktop",
    category: "performance",
    key: ctx.secret,
  });
  const raw = await call(
    ctx,
    `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`,
    undefined,
    30000
  );
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200) {
    const score = raw.json?.lighthouseResult?.categories?.performance?.score;
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: `PageSpeed Insights responded${typeof score === "number" ? ` (example.com performance ${Math.round(score * 100)}/100)` : ""}.`,
      quota: null,
      recommendation: null,
    });
  }
  const error = raw.json?.error;
  const reasons: string[] = Array.isArray(error?.errors)
    ? error.errors.map((e: any) => String(e?.reason ?? "")).filter(Boolean)
    : [];
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerStatus: error?.status,
    providerMessage: error?.message,
    reasons,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: `${error?.status ?? "HTTP error"}: ${error?.message ?? (raw.text || "no response body")}`,
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeApollo(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const endpoints = [
    "https://api.apollo.io/v1/auth/health",
    "https://api.apollo.io/api/v1/auth/health",
  ];
  let raw: RawCall | null = null;
  for (const url of endpoints) {
    raw = await call(ctx, url, {
      headers: { "X-Api-Key": ctx.secret, Accept: "application/json" },
    });
    if (raw.httpStatus !== 404) break;
  }
  raw = raw!;
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: `Apollo auth check passed${raw.json?.is_logged_in !== undefined ? ` (logged_in=${raw.json.is_logged_in})` : ""}.`,
      quota: null,
      recommendation: null,
    });
  }
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerMessage: raw.json?.error ?? raw.text,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: raw.json?.error ?? (raw.text || `HTTP ${raw.httpStatus}`),
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeHunter(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const params = new URLSearchParams({ api_key: ctx.secret });
  const raw = await call(ctx, `https://api.hunter.io/v2/account?${params.toString()}`);
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200) {
    const data = raw.json?.data ?? {};
    const credits = data?.requests?.credits ?? {};
    const searches = data?.requests?.searches ?? {};
    const verifications = data?.requests?.verifications ?? {};
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: `Hunter account reachable (plan: ${data?.plan_name ?? "unknown"}).`,
      quota: {
        plan: data?.plan_name ? String(data.plan_name) : null,
        creditsAvailable: typeof credits.available === "number" ? credits.available : null,
        creditsRemaining: typeof credits.remaining === "number" ? credits.remaining : null,
        searchesRemaining: typeof searches.remaining === "number" ? searches.remaining : null,
        verificationsRemaining:
          typeof verifications.remaining === "number" ? verifications.remaining : null,
      },
      recommendation: null,
    });
  }
  const providerError = raw.json?.errors?.[0];
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerMessage: providerError?.details ?? providerError?.id ?? raw.text,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: providerError
      ? `${providerError.code ?? "error"}: ${providerError.details ?? providerError.id ?? ""}`
      : raw.text || `HTTP ${raw.httpStatus}`,
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeYouTube(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const raw = await call(
    ctx,
    `https://www.googleapis.com/youtube/v3/i18nRegions?part=snippet&hl=en&key=${encodeURIComponent(ctx.secret)}`
  );
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: "YouTube Data API responded.",
      quota: null,
      recommendation: null,
    });
  }
  const error = raw.json?.error;
  const reasons: string[] = Array.isArray(error?.errors)
    ? error.errors.map((e: any) => String(e?.reason ?? "")).filter(Boolean)
    : [];
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerStatus: error?.status,
    providerMessage: error?.message,
    reasons,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: `${error?.status ?? "HTTP error"}: ${error?.message ?? (raw.text || "no response body")}`,
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeX(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const raw = await call(ctx, "https://api.twitter.com/2/usage/tweets", {
    headers: { Authorization: `Bearer ${ctx.secret}` },
  });
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: "X API responded.",
      quota: null,
      recommendation: null,
    });
  }
  const detail = raw.json?.detail ?? raw.json?.title ?? raw.json?.errors?.[0]?.message ?? raw.text;
  const classified = classifyHttpFailure({ httpStatus: raw.httpStatus, providerMessage: detail });
  return finish(ctx, raw, {
    status: classified.status,
    message: detail || `HTTP ${raw.httpStatus}`,
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeReddit(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  if (!ctx.secondary) {
    return {
      status: "CONFIGURED",
      httpStatus: null,
      message: "Reddit needs both a client id and a client secret before it can be tested.",
      quota: null,
      recommendation: "Save the Reddit client secret too.",
      latencyMs: 0,
      testedAt: ctx.now.toISOString(),
      billableCall: false,
    };
  }
  const basic = Buffer.from(`${ctx.secret}:${ctx.secondary}`).toString("base64");
  const raw = await call(ctx, "https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "AILeadGen/1.0",
    },
    body: "grant_type=client_credentials",
  });
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200 && raw.json?.access_token) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: "Reddit OAuth token issued.",
      quota: null,
      recommendation: null,
    });
  }
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus,
    providerMessage: raw.json?.error ?? raw.text,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: raw.json?.error ?? (raw.text || `HTTP ${raw.httpStatus}`),
    quota: null,
    recommendation: classified.recommendation,
  });
}

async function probeTikTok(ctx: ProbeContext): Promise<DataSourceProbeResult> {
  const raw = await call(
    ctx,
    "https://open.tiktokapis.com/v2/user/info/?fields=display_name",
    { headers: { Authorization: `Bearer ${ctx.secret}` } }
  );
  if (raw.networkError || raw.httpStatus === null) return networkFailure(ctx, raw);
  if (raw.httpStatus === 200 && !raw.json?.error?.code) {
    return finish(ctx, raw, {
      status: "CONNECTED",
      message: "TikTok Display API responded.",
      quota: null,
      recommendation: null,
    });
  }
  const detail = raw.json?.error?.message ?? raw.text;
  const classified = classifyHttpFailure({
    httpStatus: raw.httpStatus === 200 ? 400 : raw.httpStatus,
    providerStatus: raw.json?.error?.code,
    providerMessage: detail,
  });
  return finish(ctx, raw, {
    status: classified.status,
    message: detail || `HTTP ${raw.httpStatus}`,
    quota: null,
    recommendation: classified.recommendation,
  });
}

/**
 * Probe one provider. `fetchImpl`/`now` are injectable for tests. Providers
 * without a safe read-only endpoint return CONFIGURED (never CONNECTED).
 */
export async function probeDataSource(params: {
  providerKey: string;
  secret: string | null;
  secondary?: string | null;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<DataSourceProbeResult> {
  const ctx: ProbeContext = {
    secret: params.secret ?? "",
    secondary: params.secondary ?? null,
    fetchImpl: params.fetchImpl ?? fetch,
    now: params.now ?? new Date(),
  };
  const testedAt = ctx.now.toISOString();

  if (!ctx.secret && !ctx.secondary) {
    return {
      status: "NOT_CONFIGURED",
      httpStatus: null,
      message: "No API key is saved for this provider.",
      quota: null,
      recommendation: "Save a provider API key first.",
      latencyMs: 0,
      testedAt,
      billableCall: false,
    };
  }

  switch (params.providerKey) {
    case "google_places":
      return probeGooglePlaces(ctx);
    case "pagespeed":
      return probePageSpeed(ctx);
    case "apollo":
      return probeApollo(ctx);
    case "hunter":
    case "email_verifier":
      return probeHunter(ctx);
    case "youtube":
      return probeYouTube(ctx);
    case "x":
      return probeX(ctx);
    case "reddit":
      return probeReddit(ctx);
    case "tiktok":
      return probeTikTok(ctx);
    case "builtwith":
    case "phone_verifier":
    default:
      return {
        status: "CONFIGURED",
        httpStatus: null,
        message:
          "A key is saved, but this provider has no non-chargeable connectivity test in the app.",
        quota: null,
        recommendation:
          "The key will be used on the next real request; its errors will appear in the activity log.",
        latencyMs: 0,
        testedAt,
        billableCall: false,
      };
  }
}
