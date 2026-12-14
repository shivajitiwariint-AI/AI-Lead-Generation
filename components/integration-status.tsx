"use client";

import { Badge } from "@/components/ui/badge";
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IntegrationStatus } from "@/lib/integration-status";

export type ConnectionStatus = IntegrationStatus;

const STATUS_STYLE: Record<
  ConnectionStatus,
  { label: string; className: string; icon: "ok" | "warn" | "bad" | "muted" }
> = {
  NOT_CONFIGURED: {
    label: "Not configured",
    className: "border-border text-muted-foreground",
    icon: "muted",
  },
  CONFIGURED: {
    label: "Configured — not tested",
    className: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    icon: "warn",
  },
  NOT_TESTED: {
    label: "Not tested",
    className: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    icon: "warn",
  },
  TESTING: {
    label: "Testing…",
    className: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    icon: "warn",
  },
  CONNECTED: {
    label: "Connected",
    className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    icon: "ok",
  },
  UNAUTHORIZED: {
    label: "Unauthorized",
    className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    icon: "bad",
  },
  PERMISSION_DENIED: {
    label: "Permission denied",
    className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    icon: "bad",
  },
  QUOTA_EXCEEDED: {
    label: "Quota exceeded",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    icon: "warn",
  },
  RATE_LIMITED: {
    label: "Rate limited",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    icon: "warn",
  },
  BILLING_REQUIRED: {
    label: "Billing required",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    icon: "warn",
  },
  MODEL_UNAVAILABLE: {
    label: "Model unavailable",
    className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    icon: "bad",
  },
  NETWORK_ERROR: {
    label: "Network error",
    className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    icon: "bad",
  },
  CONNECTION_FAILED: {
    label: "Connection failed",
    className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    icon: "bad",
  },
  DISABLED: {
    label: "Disabled",
    className: "border-border text-muted-foreground",
    icon: "muted",
  },
};

export function IntegrationStatusBadge({ status }: { status: ConnectionStatus }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.NOT_CONFIGURED;
  const Icon =
    style.icon === "ok"
      ? CheckCircle2
      : style.icon === "warn"
        ? AlertTriangle
        : style.icon === "bad"
          ? XCircle
          : HelpCircle;
  return (
    <Badge variant="outline" className={cn("gap-1", style.className)}>
      <Icon className="h-3 w-3" /> {style.label}
    </Badge>
  );
}

export interface TestResultShape {
  status?: string;
  httpStatus?: number | null;
  message?: string;
  quota?: Record<string, number | string | null> | null;
  recommendation?: string | null;
  latencyMs?: number;
  testedAt?: string;
}

export function IntegrationTestDetails({
  result,
  lastTestAt,
  lastSuccessAt,
}: {
  result: TestResultShape | null;
  lastTestAt: string | null;
  lastSuccessAt: string | null;
}) {
  if (!lastTestAt && !result) {
    return (
      <p className="text-xs text-muted-foreground">
        Never tested. A saved key is not a connection until a provider test succeeds.
      </p>
    );
  }
  const quotaEntries = result?.quota
    ? Object.entries(result.quota).filter(([, value]) => value !== null && value !== undefined)
    : [];
  return (
    <div className="space-y-1 rounded-md border border-border bg-muted/30 p-2 text-xs">
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
        {lastTestAt && <span>Last test: {new Date(lastTestAt).toLocaleString()}</span>}
        {lastSuccessAt && (
          <span className="text-emerald-700 dark:text-emerald-300">
            Last success: {new Date(lastSuccessAt).toLocaleString()}
          </span>
        )}
        {result?.httpStatus !== null && result?.httpStatus !== undefined && (
          <span>HTTP {result.httpStatus}</span>
        )}
        {typeof result?.latencyMs === "number" && <span>{result.latencyMs} ms</span>}
      </div>
      {result?.message && <p className="break-words">{result.message}</p>}
      {quotaEntries.length > 0 && (
        <p className="text-muted-foreground">
          Quota: {quotaEntries.map(([key, value]) => `${key}=${value}`).join(" · ")}
        </p>
      )}
      {result?.recommendation && (
        <p className="text-amber-800 dark:text-amber-200">Fix: {result.recommendation}</p>
      )}
    </div>
  );
}
