"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  summarizeIntegrationHealth,
  type IntegrationHealthCounts,
} from "@/lib/integration-status";
import type { ConnectionStatus } from "@/components/integration-status";

const TILES: Array<{
  key: keyof Omit<IntegrationHealthCounts, "lastCheckedAt">;
  label: string;
  className?: string;
}> = [
  { key: "total", label: "Integrations" },
  { key: "configured", label: "Configured" },
  { key: "verified", label: "Verified", className: "text-emerald-700 dark:text-emerald-300" },
  { key: "failed", label: "Failed", className: "text-red-700 dark:text-red-300" },
  { key: "notTested", label: "Not tested" },
  { key: "disabled", label: "Disabled" },
];

/**
 * Integration health at a glance. Counts come from recorded test results -
 * a saved key is never counted as verified.
 */
export function IntegrationHealthSummary({
  statuses,
  lastCheckedAt,
}: {
  statuses: ConnectionStatus[];
  lastCheckedAt: string | null;
}) {
  const counts = summarizeIntegrationHealth(statuses, lastCheckedAt);
  return (
    <Card>
      <CardContent className="space-y-2 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Integration health</p>
          <p className="text-xs text-muted-foreground">
            {counts.lastCheckedAt
              ? `Last health check: ${new Date(counts.lastCheckedAt).toLocaleString()}`
              : "No health check yet"}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {TILES.map((tile) => (
            <div key={tile.key} className="rounded-md border border-border bg-muted/20 p-2">
              <p className={cn("text-lg font-semibold leading-tight", tile.className)}>
                {counts[tile.key]}
              </p>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {tile.label}
              </p>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">
          Verified requires a successful provider test. Saved configuration alone is only
          &quot;configured&quot;.
        </p>
      </CardContent>
    </Card>
  );
}
