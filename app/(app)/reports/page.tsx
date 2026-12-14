"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Target,
  Users,
  Mail,
  IndianRupee,
} from "lucide-react";

const COLORS = [1, 2, 3, 4, 5].map((index) => `hsl(var(--chart-${index}))`);

export default function ReportsPage() {
  const [report, setReport] = useState<any>(null);
  const [searchAnalytics, setSearchAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const [res, analyticsRes] = await Promise.all([
        fetch("/api/v1/reports"),
        fetch("/api/v1/search-analytics"),
      ]);
      if (res.ok) {
        const data = await res.json();
        setReport(data);
      }
      if (analyticsRes.ok) {
        const analytics = await analyticsRes.json().catch(() => null);
        setSearchAnalytics(analytics?.data ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const maxStatusCount = Math.max(1, ...(report?.leadsByStatus ?? []).map((s: any) => s.count ?? 0));
  const maxSourceCount = Math.max(1, ...(report?.leadsBySource ?? []).map((s: any) => s.count ?? 0));
  const maxOriginCount = Math.max(1, ...(report?.leadsByOrigin ?? []).map((s: any) => s.count ?? 0));

  if (loading && !report) {
    return (
      <div className="w-full">
        <div className="flex items-center justify-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Reports & Analytics</h1>
        <p className="text-muted-foreground">
          Track lead performance, conversion rates, and pipeline health.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard
          title="Total Leads"
          value={report?.totalLeads ?? 0}
          icon={Users}
          color="text-primary"
        />
        <StatCard
          title="Genuine Won Deals"
          value={report?.wonCount ?? 0}
          hint={
            report?.demoWonCount
              ? `${report.demoWonCount} demo/unknown won excluded`
              : "Demo/unknown origins excluded"
          }
          icon={Target}
          color="text-green"
        />
        <StatCard
          title="Conversion Rate"
          value={`${(report?.conversionRate ?? 0).toFixed(1)}%`}
          hint={`${report?.genuineLeads ?? 0} genuine lead(s)`}
          icon={Mail}
          color="text-blue"
        />
      </div>

      <Card className="mt-6 border-primary/20 bg-primary/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <IndianRupee className="h-4 w-4 text-primary" /> Deal revenue
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Won amounts, payment status, cohort and campaign attribution. Recorded facts only —
              demo data is excluded.
            </p>
          </div>
          <Button size="sm" variant="outline" asChild>
            <a href="/revenue">Open revenue</a>
          </Button>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Search analytics</CardTitle>
          <CardDescription>
            Aggregated from genuine research runs. Unknown measurements are shown as
            &quot;unknown&quot;, never invented.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!searchAnalytics || searchAnalytics.total === 0 ? (
            <p className="text-sm text-muted-foreground">
              No searches recorded yet. Run AI research to populate this report.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: "Searches", value: searchAnalytics.total },
                  { label: "Successful", value: searchAnalytics.successful },
                  { label: "Partial", value: searchAnalytics.partial },
                  { label: "Failed", value: searchAnalytics.failed },
                  { label: "No matches", value: searchAnalytics.noMatches },
                  { label: "Running", value: searchAnalytics.stillRunning },
                  { label: "Candidates", value: searchAnalytics.candidates },
                  { label: "Accepted leads", value: searchAnalytics.accepted },
                  {
                    label: "Acceptance rate",
                    value:
                      searchAnalytics.acceptanceRate === null
                        ? "unknown"
                        : `${searchAnalytics.acceptanceRate}%`,
                  },
                  {
                    label: "Duplicate rate",
                    value:
                      searchAnalytics.duplicateRate === null
                        ? "unknown"
                        : `${searchAnalytics.duplicateRate}%`,
                  },
                  { label: "Qualified", value: searchAnalytics.qualified },
                  { label: "Rejected", value: searchAnalytics.rejected },
                ].map((tile) => (
                  <div key={tile.label} className="rounded-md border border-border bg-muted/20 p-2">
                    <p className="text-lg font-semibold leading-tight">{tile.value}</p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {tile.label}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Provider errors</p>
                  {searchAnalytics.providerErrors.length === 0 ? (
                    <p className="mt-1 text-sm text-muted-foreground">None recorded.</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-sm">
                      {searchAnalytics.providerErrors.map((row: any) => (
                        <li
                          key={row.source}
                          className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1"
                        >
                          <span className="truncate">{row.source}</span>
                          <Badge variant="destructive">{row.count}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    Completed sources
                  </p>
                  {searchAnalytics.completedSources.length === 0 ? (
                    <p className="mt-1 text-sm text-muted-foreground">None recorded.</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-sm">
                      {searchAnalytics.completedSources.map((row: any) => (
                        <li
                          key={row.source}
                          className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1"
                        >
                          <span className="truncate">{row.source}</span>
                          <Badge variant="secondary">{row.count}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Billing: {searchAnalytics.billing.confirmed} confirmed ·{" "}
                {searchAnalytics.billing.unknown} unknown
                {searchAnalytics.lastRunAt
                  ? ` · last search ${new Date(searchAnalytics.lastRunAt).toLocaleString()}`
                  : ""}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 mt-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Leads by Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {(report?.leadsByStatus?.length ?? 0) > 0 ? (
                <div className="flex items-end h-full gap-2 p-4">
                  {report.leadsByStatus.map((item: any, i: number) => (
                    <div
                      key={item.status}
                      className="flex-1 flex flex-col items-center gap-1"
                      style={{ height: `${Math.min((item.count / maxStatusCount) * 100, 100)}%` }}
                    >
                      <div
                        className="h-4 w-full rounded-t-lg"
                        style={{ backgroundColor: COLORS[i % COLORS.length] }}
                      />
                      <span className="text-xs text-muted-foreground">
                        {item.status.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                      </span>
                      <span className="text-xs font-medium">{item.count}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  No data
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Leads by Source</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {(report?.leadsBySource?.length ?? 0) > 0 ? (
                report.leadsBySource.map((item: any, i: number) => (
                  <div key={item.source} className="flex items-center justify-between py-2">
                    <span className="text-sm text-muted-foreground">
                      {item.source.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                    </span>
                    <div className="w-full max-w-[200px] h-2 bg-border rounded-full overflow-hidden ml-4">
                      <div className="h-full rounded-full" style={{ width: `${Math.min((item.count / maxSourceCount) * 100, 100)}%`, backgroundColor: COLORS[i % COLORS.length] }} />
                    </div>
                    <span className="text-sm font-medium">{item.count}</span>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground text-center py-4">No data</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 mt-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Leads by Data Origin</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {(report?.leadsByOrigin?.length ?? 0) > 0 ? (
                report.leadsByOrigin.map((item: any, i: number) => (
                  <div key={item.origin} className="flex items-center justify-between py-2">
                    <span className="text-sm text-muted-foreground">
                      {String(item.origin).replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                    </span>
                    <div className="w-full max-w-[200px] h-2 bg-border rounded-full overflow-hidden ml-4">
                      <div className="h-full rounded-full" style={{ width: `${Math.min((item.count / maxOriginCount) * 100, 100)}%`, backgroundColor: COLORS[i % COLORS.length] }} />
                    </div>
                    <span className="text-sm font-medium">{item.count}</span>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground text-center py-4">No data</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              Mock/demo and unknown-origin leads are excluded from automated outreach until verified.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Leads by Verification</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {(report?.leadsByVerification?.length ?? 0) > 0 ? (
                report.leadsByVerification.map((item: any) => (
                  <div key={item.status} className="flex items-center justify-between py-2">
                    <span className="text-sm text-muted-foreground">
                      {String(item.status).replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                    </span>
                    <Badge variant="secondary">{item.count}</Badge>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground text-center py-4">No data</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6 p-6">
        <h3 className="text-sm font-semibold mb-4">Metric Definitions</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Leads", desc: "All leads in the CRM" },
            { label: "New This Week", desc: "Leads created in last 7 days" },
            { label: "Qualified", desc: "Leads with AI score >= 80" },
            { label: "Conversion Rate", desc: "Genuine won / genuine leads (demo excluded)" },
          ].map((m) => (
            <div key={m.label} className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs font-medium">{m.label}</p>
              <p className="text-[10px] text-muted-foreground">{m.desc}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function StatCard({
  title,
  value,
  hint,
  icon: Icon,
  color,
}: {
  title: string;
  value: number | string;
  hint?: string;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className={`h-4 w-4 ${color}`} />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
