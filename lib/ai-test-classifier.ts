import type { IntegrationStatus } from "@/lib/integration-status";

/**
 * Pure classification of AI provider/model test outcomes (unit-tested).
 * A provider error is mapped to an explicit status; nothing is reported as
 * CONNECTED unless the call actually succeeded.
 */

/** Strip key-like strings and control characters from provider errors. */
export function sanitizeAiError(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value)
    .replace(/\b(?:sk|key|tok|gsk|xai)[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/[\u0000-\u001f]+/g, " ");
  const clean = text.replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 400) : null;
}

export function classifyAiError(message: string | null | undefined): {
  status: IntegrationStatus;
  httpStatus: number | null;
} {
  const text = String(message ?? "").toLowerCase();
  const match = text.match(/\b([45]\d\d)\b/);
  const httpStatus = match ? Number(match[1]) : null;

  if (/no api key|not configured|missing.*(key|credential)|no credential/.test(text)) {
    return { status: "NOT_CONFIGURED", httpStatus: null };
  }
  if (/is disabled|provider.*disabled/.test(text)) {
    return { status: "DISABLED", httpStatus };
  }
  if (
    httpStatus === 401 ||
    /unauthorized|invalid api key|incorrect api key|authentication|invalid.*token|api key not valid/.test(text)
  ) {
    return { status: "UNAUTHORIZED", httpStatus: httpStatus ?? 401 };
  }
  if (
    /insufficient_quota|credit balance|billing|payment required|insufficient (credit|funds)/.test(text)
  ) {
    return { status: "BILLING_REQUIRED", httpStatus: httpStatus ?? 402 };
  }
  if (httpStatus === 429 || /rate limit|too many requests/.test(text)) {
    return { status: "RATE_LIMITED", httpStatus: httpStatus ?? 429 };
  }
  if (/quota|exceeded your current quota/.test(text)) {
    return { status: "QUOTA_EXCEEDED", httpStatus };
  }
  if (httpStatus === 403 || /permission|forbidden|not have access/.test(text)) {
    return { status: "PERMISSION_DENIED", httpStatus: httpStatus ?? 403 };
  }
  if (
    httpStatus === 404 ||
    /model.*(not found|does not exist|not available|unavailable|deprecated)|no such model|invalid model/.test(
      text
    )
  ) {
    return { status: "MODEL_UNAVAILABLE", httpStatus: httpStatus ?? 404 };
  }
  if (
    /timeout|timed out|etimedout|enotfound|econnrefused|econnreset|network|fetch failed|socket hang up|worker is offline|worker offline/.test(
      text
    )
  ) {
    return { status: "NETWORK_ERROR", httpStatus };
  }
  return { status: "CONNECTION_FAILED", httpStatus };
}
