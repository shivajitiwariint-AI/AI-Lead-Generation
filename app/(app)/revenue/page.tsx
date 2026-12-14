"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AlertTriangle,
  ArrowRight,
  HandCoins,
  IndianRupee,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { formatINR } from "@/lib/revenue";

interface Bucket {
  key: string;
  label: string;
  count: number;
  value: number;
}

interface RevenueReport {
  currency: "INR";
  genuine: {
    wonCount: number;
    wonValue: number;
    paidCount: number;
    paidValue: number;
    outstandingCount: number;
    outstandingValue: number;
    averageWonValue: number;
    wonWithoutValue: number;
    pipelineCount: number;
    pipelineValue: number;
    lostCount: number;
    lostValue: number;
  };
  excluded: { wonCount: number; wonValue: number; totalCount: number };
  bySource: Bucket[];
  byCampaign: Bucket[];
  byPaymentStatus: Bucket[];
  byMonth: Bucket[];
  generatedAt: string;
  dataQuality: { wonWithoutValue: number; excludedDeals: number; note: string };
}

function StatCard({
  title,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  title: string;
  value: string | number;
  hint?: string;
  icon: React.ElementType;
  tone?: "default" | "success" | "warning";
}) {
  const iconClass =
    tone === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : "text-primary";
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className={`h-4 w-4 ${iconClass}`} />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function BucketTable({
  title,
  description,
  rows,
  empty,
}: {
  title: string;
  description: string;
  rows: Bucket[];
  empty: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="py-2 font-medium text-muted-foreground">Segment</th>
                  <th className="py-2 text-right font-medium text-muted-foreground">Won</th>
                  <th className="py-2 text-right font-medium text-muted-foreground">Value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-b border-border last:border-0">
                    <td className="py-2 capitalize">{row.label.replace(/\b\w/g, (c) => c.toUpperCase())}</td>
                    <td className="py-2 text-right text-muted-foreground">{row.count}</td>
                    <td className="py-2 text-right font-medium">{formatINR(row.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function RevenuePage() {
  const [report, setReport] = useState<RevenueReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/revenue");
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Could not load revenue");
      setReport(data);
    } catch (err: any) {
      setError(err?.message || "Could not load revenue");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !report) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-amber-600" />
          <p className="text-sm font-medium">{error ?? "Revenue is unavailable"}</p>
          <Button size="sm" className="mt-3" onClick={load}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const maxMonth = Math.max(1, ...report.byMonth.map((row) => row.value));
  const hasData =
    report.genuine.wonCount > 0 ||
    report.genuine.pipelineCount > 0 ||
    report.excluded.totalCount > 0;

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Revenue</h1>
          <p className="text-muted-foreground">
            Recorded deal facts only. Genuine revenue excludes demo, mock and unknown-origin leads.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/pipeline">
              Pipeline <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/reports">
              Reports <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {!hasData && (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            <IndianRupee className="mx-auto mb-2 h-7 w-7 opacity-60" />
            <p className="text-sm font-medium text-foreground">No deal amounts recorded yet</p>
            <p className="mt-1 text-sm">
              Open a lead, add its deal amount and close date, then mark it won to see revenue here.
            </p>
            <Button size="sm" className="mt-3" asChild>
              <Link href="/leads">Open leads</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Genuine won revenue"
          value={formatINR(report.genuine.wonValue)}
          hint={`${report.genuine.wonCount} won deal(s) with recorded amounts`}
          icon={TrendingUp}
          tone="success"
        />
        <StatCard
          title="Paid"
          value={formatINR(report.genuine.paidValue)}
          hint={`${report.genuine.paidCount} won deal(s) marked paid`}
          icon={Wallet}
          tone="success"
        />
        <StatCard
          title="Outstanding"
          value={formatINR(report.genuine.outstandingValue)}
          hint={`${report.genuine.outstandingCount} won deal(s) not marked paid`}
          icon={HandCoins}
          tone="warning"
        />
        <StatCard
          title="Open pipeline"
          value={formatINR(report.genuine.pipelineValue)}
          hint={`${report.genuine.pipelineCount} open lead(s) with amounts`}
          icon={IndianRupee}
        />
        <StatCard
          title="Average won deal"
          value={formatINR(report.genuine.averageWonValue)}
          hint="Across won deals with a recorded amount"
          icon={Target}
        />
        <StatCard
          title="Lost / disqualified"
          value={formatINR(report.genuine.lostValue)}
          hint={`${report.genuine.lostCount} closed deal(s)`}
          icon={AlertTriangle}
        />
      </div>

      {(report.genuine.wonWithoutValue > 0 || report.excluded.totalCount > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {report.genuine.wonWithoutValue > 0 && (
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardContent className="flex items-start gap-2 py-4 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-medium">
                    {report.genuine.wonWithoutValue} won lead(s) have no deal amount
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    They are counted as won but contribute ₹0 to revenue. Add the amount on the lead
                    to include it.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          {report.excluded.totalCount > 0 && (
            <Card>
              <CardContent className="py-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">Excluded from genuine revenue</p>
                  <Badge variant="outline">demo / unknown</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {report.excluded.totalCount} lead(s) — {report.excluded.wonCount} won worth{" "}
                  {formatINR(report.excluded.wonValue)}. These are shown apart so demo data cannot
                  inflate real results.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <BucketTable
          title="Revenue by source"
          description="Genuine won revenue attributed to the lead's first recorded source."
          rows={report.bySource}
          empty="No genuine won revenue yet."
        />
        <BucketTable
          title="Revenue by campaign"
          description="A lead is attributed to its first linked campaign to avoid double counting."
          rows={report.byCampaign}
          empty="No won revenue linked to a campaign yet."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <BucketTable
          title="Payment status"
          description="Only deals explicitly marked paid count as paid."
          rows={report.byPaymentStatus}
          empty="No won deals to split by payment status."
        />

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Won revenue by close month</CardTitle>
            <CardDescription>Based on the recorded close date (fallback: creation month).</CardDescription>
          </CardHeader>
          <CardContent>
            {report.byMonth.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No closed revenue yet.</p>
            ) : (
              <div className="space-y-3">
                {report.byMonth.map((row) => (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{row.label}</span>
                      <span className="font-medium">
                        {formatINR(row.value)}{" "}
                        <span className="font-normal text-muted-foreground">({row.count})</span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(4, (row.value / maxMonth) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">{report.dataQuality.note}</p>
    </div>
  );
}
