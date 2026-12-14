"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { humanizeCode } from "@/lib/humanize";

interface PlanOption {
  id: string;
  name: string;
  slug: string | null;
  priceMonthly: number | null;
  priceAnnual: number | null;
}

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  planId: string | null;
  status: string;
  planName: string | null;
  subscription: {
    id: string;
    planId: string;
    status: string;
    billingCycle: string;
    cancelAtPeriodEnd: boolean;
    currentPeriodStart: string;
    currentPeriodEnd: string;
  } | null;
}

const SETTABLE_STATUSES = ["ACTIVE", "TRIALING", "PAST_DUE", "PAUSED", "SUSPENDED", "CANCELED"] as const;

export default function AdminSubscriptionsPage() {
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<Record<string, string>>({});
  const [selectedCycle, setSelectedCycle] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/subscriptions", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not load subscriptions");
      setTenants(Array.isArray(body?.data) ? body.data : []);
      setPlans(Array.isArray(body?.plans) ? body.plans : []);
    } catch (e: any) {
      toast.error(e.message || "Could not load subscriptions");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const post = async (tenantId: string, payload: Record<string, unknown>, success: string) => {
    setBusyId(tenantId);
    try {
      const res = await fetch("/api/v1/admin/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId, ...payload }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Update failed");
      toast.success(success);
      await load();
    } catch (e: any) {
      toast.error(e.message || "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  if (loading && tenants.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Subscriptions</h1>
          <p className="text-muted-foreground">
            Assign plans, renew periods, and manage lifecycle status per company.
          </p>
        </div>
        <Button variant="outline" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company subscriptions</CardTitle>
          <CardDescription>
            Assignments take effect immediately and are audit-logged. Paid activation should
            normally follow a verified payment (see Payments).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {tenants.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No companies yet.</p>
          ) : (
            <div className="space-y-3">
              {tenants.map((tenant) => {
                const sub = tenant.subscription;
                const busy = busyId === tenant.id;
                return (
                  <div
                    key={tenant.id}
                    className="flex flex-col gap-3 rounded-lg border border-border p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{tenant.name}</span>
                        {sub ? (
                          <Badge variant="secondary">{humanizeCode(sub.status)}</Badge>
                        ) : (
                          <Badge variant="outline">No subscription</Badge>
                        )}
                      </div>
                      <p className="truncate text-sm text-muted-foreground">
                        {tenant.slug} · Plan: {tenant.planName ?? "—"}
                        {sub
                          ? ` · until ${new Date(sub.currentPeriodEnd).toLocaleDateString()} (${humanizeCode(sub.billingCycle)})`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={selectedPlan[tenant.id] ?? sub?.planId ?? tenant.planId ?? ""}
                        onValueChange={(v) => setSelectedPlan((s) => ({ ...s, [tenant.id]: v }))}
                      >
                        <SelectTrigger className="w-[170px]">
                          <SelectValue placeholder="Select plan" />
                        </SelectTrigger>
                        <SelectContent>
                          {plans.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                              {p.priceMonthly === null ? " (Custom)" : ` — ₹${p.priceMonthly}/mo`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={selectedCycle[tenant.id] ?? "monthly"}
                        onValueChange={(v) => setSelectedCycle((s) => ({ ...s, [tenant.id]: v }))}
                      >
                        <SelectTrigger className="w-[120px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="annual">Annual</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          post(
                            tenant.id,
                            {
                              planId: selectedPlan[tenant.id] ?? sub?.planId ?? tenant.planId ?? "",
                              cycle: selectedCycle[tenant.id] ?? "monthly",
                            },
                            "Plan assigned"
                          )
                        }
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Assign"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !sub}
                        onClick={() => post(tenant.id, { action: "renew" }, "Subscription renewed")}
                      >
                        Renew
                      </Button>
                      <Select
                        value={sub?.status ?? ""}
                        onValueChange={(v) =>
                          post(tenant.id, { action: "setStatus", status: v }, "Status updated")
                        }
                      >
                        <SelectTrigger className="w-[150px]">
                          <SelectValue placeholder="Set status" />
                        </SelectTrigger>
                        <SelectContent>
                          {SETTABLE_STATUSES.map((s) => (
                            <SelectItem key={s} value={s}>
                              {humanizeCode(s)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
