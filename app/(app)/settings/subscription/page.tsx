"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { humanizeCode } from "@/lib/humanize";

interface MeResponse {
  plan: {
    name: string | null;
    slug: string | null;
    priceMonthly: number | null;
    priceAnnual: number | null;
    currency: string;
    features: string[];
    supportLevel: string | null;
  } | null;
  subscription: {
    status: string;
    billingCycle: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    internal: boolean;
  } | null;
  limits: Record<string, number | null>;
  usage: {
    leads: number;
    users: number;
    campaigns: number;
    documents: number;
    emailsSentToday: number;
    aiTokensThisMonth: number;
    aiRequestsThisMonth: number;
  };
  writeBlocked: boolean;
  availablePlans: Array<{
    id: string;
    name: string;
    slug: string | null;
    description: string | null;
    priceMonthly: number | null;
    priceAnnual: number | null;
    currency: string;
    supportLevel: string | null;
    features: string[];
    limits: Record<string, unknown>;
  }>;
  billingHistory: Array<{
    id: string;
    amount: number;
    currency: string;
    status: string;
    method: string | null;
    reference: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
}

function formatMoney(amount: number | null, currency: string) {
  if (amount === null) return "Custom";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit === null || limit === 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium">
          {used.toLocaleString()} {limit === null ? "(unlimited)" : `/ ${limit.toLocaleString()}`}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${limit === null ? 0 : pct}%` }}
        />
      </div>
    </div>
  );
}

export default function SubscriptionPage() {
  const [data, setData] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/subscriptions/me", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not load subscription");
      setData(body);
      setError(null);
    } catch (e: any) {
      setError(e.message || "Could not load subscription");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Subscription</CardTitle>
          <CardDescription>{error || "No subscription data available."}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { plan, subscription, limits, usage } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Subscription</h1>
        <p className="text-muted-foreground">Your plan, usage limits and billing history.</p>
      </div>

      {data.writeBlocked && (
        <Card className="border-destructive/40">
          <CardContent className="pt-6 text-sm">
            Your subscription is inactive or expired, so creating new records and AI actions are
            paused. Your existing data remains available to view. Please renew or upgrade to
            continue.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Current plan
              {subscription && <Badge variant="secondary">{humanizeCode(subscription.status)}</Badge>}
              {subscription?.internal && <Badge>Internal</Badge>}
            </CardTitle>
            <CardDescription>
              {plan?.name ?? "No plan assigned"}
              {plan ? ` · ${formatMoney(plan.priceMonthly, plan.currency)}/month` : ""}
              {plan?.priceAnnual != null
                ? ` · ${formatMoney(plan.priceAnnual, plan.currency)}/year`
                : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {plan?.supportLevel && (
              <p>
                <span className="text-muted-foreground">Support:</span> {plan.supportLevel}
              </p>
            )}
            {subscription ? (
              <>
                <p>
                  <span className="text-muted-foreground">Billing cycle:</span>{" "}
                  {humanizeCode(subscription.billingCycle)}
                </p>
                <p>
                  <span className="text-muted-foreground">Current period:</span>{" "}
                  {formatDate(subscription.currentPeriodStart)} → {formatDate(subscription.currentPeriodEnd)}
                </p>
                {subscription.cancelAtPeriodEnd && (
                  <p className="text-muted-foreground">Cancels at period end.</p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground">No active subscription record.</p>
            )}
            {plan && plan.features.length > 0 && (
              <ul className="list-inside list-disc pt-2 text-muted-foreground">
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>Current usage against your plan limits</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageBar label="Leads" used={usage.leads} limit={limits.maxLeads ?? null} />
            <UsageBar label="Team members" used={usage.users} limit={limits.maxUsers ?? null} />
            <UsageBar label="Campaigns" used={usage.campaigns} limit={limits.maxCampaigns ?? null} />
            <UsageBar label="Knowledge documents" used={usage.documents} limit={limits.maxDocuments ?? null} />
            <UsageBar label="Emails sent today" used={usage.emailsSentToday} limit={limits.emailDaily ?? null} />
            <UsageBar label="AI requests (month)" used={usage.aiRequestsThisMonth} limit={limits.aiRequestsMonthly ?? null} />
            <UsageBar label="AI tokens (month)" used={usage.aiTokensThisMonth} limit={limits.aiTokensMonthly ?? null} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Available plans</CardTitle>
          <CardDescription>
            Upgrades are activated by your administrator after payment confirmation.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {data.availablePlans.map((p) => (
            <div key={p.id} className="space-y-2 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{p.name}</span>
                {plan?.slug === p.slug && <Badge>Current</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">{p.description}</p>
              <p className="text-lg font-semibold">
                {formatMoney(p.priceMonthly, p.currency)}
                <span className="text-xs font-normal text-muted-foreground"> /month</span>
              </p>
              {p.priceAnnual != null && (
                <p className="text-xs text-muted-foreground">
                  {formatMoney(p.priceAnnual, p.currency)}/year billed annually
                </p>
              )}
              <ul className="list-inside list-disc text-xs text-muted-foreground">
                {(p.features ?? []).filter((f): f is string => typeof f === "string").map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Billing history</CardTitle>
          <CardDescription>Payments recorded for your company</CardDescription>
        </CardHeader>
        <CardContent>
          {data.billingHistory.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Method</th>
                    <th className="py-2">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {data.billingHistory.map((payment) => (
                    <tr key={payment.id} className="border-b last:border-0">
                      <td className="py-2 pr-4">{formatDate(payment.paidAt ?? payment.createdAt)}</td>
                      <td className="py-2 pr-4">
                        {formatMoney(payment.amount, payment.currency)}
                      </td>
                      <td className="py-2 pr-4">
                        <Badge variant="secondary">{humanizeCode(payment.status)}</Badge>
                      </td>
                      <td className="py-2 pr-4">{payment.method ?? "—"}</td>
                      <td className="py-2">{payment.reference ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
