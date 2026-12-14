/**
 * Shared connection-status vocabulary for data sources and AI providers.
 *
 * CONNECTED is only ever produced by a real, successful provider request.
 * Saving a key produces CONFIGURED/NOT_TESTED at most.
 */

export const INTEGRATION_STATUSES = [
  "NOT_CONFIGURED",
  "CONFIGURED",
  "NOT_TESTED",
  "TESTING",
  "CONNECTED",
  "UNAUTHORIZED",
  "PERMISSION_DENIED",
  "BILLING_REQUIRED",
  "QUOTA_EXCEEDED",
  "RATE_LIMITED",
  "MODEL_UNAVAILABLE",
  "NETWORK_ERROR",
  "CONNECTION_FAILED",
  "DISABLED",
] as const;

export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export function isIntegrationStatus(value: unknown): value is IntegrationStatus {
  return (INTEGRATION_STATUSES as readonly string[]).includes(String(value));
}

export function isFailingStatus(status: IntegrationStatus): boolean {
  return [
    "UNAUTHORIZED",
    "PERMISSION_DENIED",
    "BILLING_REQUIRED",
    "QUOTA_EXCEEDED",
    "RATE_LIMITED",
    "MODEL_UNAVAILABLE",
    "NETWORK_ERROR",
    "CONNECTION_FAILED",
  ].includes(status);
}

export interface HttpFailureClassification {
  status: IntegrationStatus;
  recommendation: string | null;
}

/**
 * Map an HTTP failure to a status. Specific signals are checked before the
 * generic status so billing/quota are not reported as permission errors.
 */
export function classifyHttpFailure(params: {
  httpStatus: number;
  providerStatus?: string | null;
  providerMessage?: string | null;
  reasons?: string[];
}): HttpFailureClassification {
  const haystack = [
    params.providerStatus ?? "",
    params.providerMessage ?? "",
    ...(params.reasons ?? []),
  ]
    .join(" ")
    .toLowerCase();

  if (params.httpStatus === 401) {
    return {
      status: "UNAUTHORIZED",
      recommendation: "The API key is invalid or revoked. Create a new key and save it here.",
    };
  }
  if (params.httpStatus === 429 || /rate ?limit|too many requests/.test(haystack)) {
    return {
      status: "RATE_LIMITED",
      recommendation: "The provider is rate limiting requests. Wait a minute and test again.",
    };
  }
  if (/quota|daily limit|exceeded/.test(haystack)) {
    return {
      status: "QUOTA_EXCEEDED",
      recommendation:
        "The provider quota is exhausted. Wait for the reset or raise the quota in the provider account.",
    };
  }
  if (/billing|payment|insufficient (credit|funds)|credit balance/.test(haystack)) {
    return {
      status: "BILLING_REQUIRED",
      recommendation: "Enable billing or add credit on the provider account, then test again.",
    };
  }
  if (/service_disabled|has not been used in project|api is not enabled|access_not_configured/.test(haystack)) {
    return {
      status: "DISABLED",
      recommendation:
        "The API is not enabled for this project. Enable it in the provider console, then test again.",
    };
  }
  if (params.httpStatus === 403 || params.httpStatus === 400) {
    return {
      status: "PERMISSION_DENIED",
      recommendation:
        "The provider rejected the request. Check that this API is enabled, allowed by the key's restrictions, and that the account has permission.",
    };
  }
  if (params.httpStatus === 404) {
    return {
      status: "MODEL_UNAVAILABLE",
      recommendation: "The endpoint or model was not found. Check the model id and provider base URL.",
    };
  }
  if (params.httpStatus >= 500) {
    return {
      status: "CONNECTION_FAILED",
      recommendation: "The provider is failing right now. Retry later.",
    };
  }
  return {
    status: "CONNECTION_FAILED",
    recommendation: "The request failed. Check the provider status page and retry.",
  };
}

/** Status for a provider that is saved but switched off. */
export function disabledStatus(): IntegrationStatus {
  return "DISABLED";
}

/** Status for a provider with no credential at all. */
export function notConfiguredStatus(): IntegrationStatus {
  return "NOT_CONFIGURED";
}

export interface IntegrationHealthCounts {
  total: number;
  configured: number;
  verified: number;
  failed: number;
  notTested: number;
  disabled: number;
  notConfigured: number;
  lastCheckedAt: string | null;
}

/**
 * Summarize recorded statuses. "Configured" never implies "verified": only
 * CONNECTED counts as successfully verified.
 */
export function summarizeIntegrationHealth(
  statuses: IntegrationStatus[],
  lastCheckedAt: string | null = null
): IntegrationHealthCounts {
  const count = (predicate: (status: IntegrationStatus) => boolean) =>
    statuses.filter(predicate).length;
  return {
    total: statuses.length,
    configured: statuses.filter((s) => s !== "NOT_CONFIGURED").length,
    verified: count((s) => s === "CONNECTED"),
    failed: count(isFailingStatus),
    notTested: count((s) => s === "CONFIGURED" || s === "NOT_TESTED" || s === "TESTING"),
    disabled: count((s) => s === "DISABLED"),
    notConfigured: count((s) => s === "NOT_CONFIGURED"),
    lastCheckedAt,
  };
}
