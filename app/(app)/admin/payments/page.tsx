"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Check, CreditCard, Loader2, Plus, Trash2, Wallet, X } from "lucide-react";
import { toast } from "sonner";

interface Payment {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  planId: string | null;
  planName: string | null;
  amount: number;
  currency: string;
  status: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  method: string | null;
  reference: string | null;
  notes: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface Summary {
  collected: number;
  pending: number;
  refunded: number;
  monthCollected: number;
}

interface TenantOption {
  id: string;
  name: string;
  planId: string | null;
}

interface PlanOption {
  id: string;
  name: string;
  priceMonthly: number | null;
}

interface CompanyPlan {
  id: string;
  name: string;
  planId: string | null;
  planName: string | null;
  subscription: {
    id: string;
    planId: string;
    status: string;
    currentPeriodEnd: string;
  } | null;
}

interface GatewayStatus {
  enabled: boolean;
  provider: "RAZORPAY" | "STRIPE";
  mode: "TEST" | "LIVE";
  keySecretConfigured: boolean;
  manualPayPalEnabled: boolean;
  paypalLink: string | null;
  manualGooglePayEnabled: boolean;
  googlePayUpiId: string | null;
  manualPaymentNote: string | null;
}

const STATUS_VARIANT: Record<Payment["status"], "default" | "secondary" | "destructive" | "outline"> = {
  PAID: "default",
  PENDING: "secondary",
  FAILED: "destructive",
  REFUNDED: "outline",
};

const money = (amount: number, currency = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    maximumFractionDigits: 0,
  }).format(amount);

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [summary, setSummary] = useState<Summary>({ collected: 0, pending: 0, refunded: 0, monthCollected: 0 });
  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [companyPlans, setCompanyPlans] = useState<CompanyPlan[]>([]);
  const [planDraft, setPlanDraft] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingTenant, setSavingTenant] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const router = useRouter();

  const [form, setForm] = useState({
    tenantId: "",
    planId: "",
    amount: "",
    status: "PAID",
    method: "bank_transfer",
    reference: "",
    notes: "",
    assignPlan: true,
  });

  const loadPayments = async (status = statusFilter) => {
    const query = status === "ALL" ? "" : `?status=${status}`;
    const res = await fetch(`/api/v1/admin/payments${query}`);
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message || "Could not load payments");
    setPayments(Array.isArray(body?.data) ? body.data : []);
    setSummary(body?.summary ?? { collected: 0, pending: 0, refunded: 0, monthCollected: 0 });
    setTenants(Array.isArray(body?.tenants) ? body.tenants : []);
    setPlans(Array.isArray(body?.plans) ? body.plans : []);
  };

  const loadCompanyPlans = async () => {
    const res = await fetch("/api/v1/admin/subscriptions");
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message || "Could not load company plans");
    const rows: CompanyPlan[] = Array.isArray(body?.data) ? body.data : [];
    setCompanyPlans(rows);
    setPlanDraft(
      Object.fromEntries(rows.map((row) => [row.id, row.planId ?? ""])) as Record<string, string>
    );
  };

  const loadGateway = async () => {
    const res = await fetch("/api/v1/admin/payment-gateway");
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message || "Could not load gateway status");
    setGateway((body?.data ?? null) as GatewayStatus | null);
  };

  const load = async () => {
    setLoading(true);
    try {
      await Promise.all([
        loadPayments(statusFilter),
        loadCompanyPlans(),
        loadGateway().catch(() => null),
      ]);
    } catch (error: any) {
      toast.error(error.message || "Could not load billing data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeFilter = async (value: string) => {
    setStatusFilter(value);
    try {
      await loadPayments(value);
    } catch (error: any) {
      toast.error(error.message || "Could not load payments");
    }
  };

  const recordPayment = async () => {
    if (!form.amount || Number(form.amount) < 0) {
      toast.error("Enter a valid amount");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/v1/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: form.tenantId || null,
          planId: form.planId || null,
          amount: Number(form.amount),
          status: form.status,
          method: form.method,
          reference: form.reference.trim() || null,
          notes: form.notes.trim() || null,
          assignPlan: form.assignPlan && Boolean(form.tenantId && form.planId),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not record payment");
      toast.success("Payment recorded");
      setShowForm(false);
      setForm({ tenantId: "", planId: "", amount: "", status: "PAID", method: "bank_transfer", reference: "", notes: "", assignPlan: true });
      await load();
    } catch (error: any) {
      toast.error(error.message || "Could not record payment");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (payment: Payment, status: Payment["status"]) => {
    try {
      const res = await fetch(`/api/v1/admin/payments/${payment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Update failed");
      toast.success(`Payment marked ${status.toLowerCase()}`);
      await load();
    } catch (error: any) {
      toast.error(error.message || "Update failed");
    }
  };

  const removePayment = async (payment: Payment) => {
    if (!await appConfirm("Delete this payment record?")) return;
    try {
      const res = await fetch(`/api/v1/admin/payments/${payment.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Delete failed");
      toast.success("Payment deleted");
      await load();
    } catch (error: any) {
      toast.error(error.message || "Delete failed");
    }
  };

  const saveCompanyPlan = async (tenant: CompanyPlan) => {
    const planId = planDraft[tenant.id];
    if (!planId) {
      toast.error("Choose a plan first");
      return;
    }
    setSavingTenant(tenant.id);
    try {
      const res = await fetch("/api/v1/admin/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: tenant.id, planId }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not assign plan");
      toast.success(`${tenant.name} moved to the selected plan`);
      await Promise.all([loadCompanyPlans(), loadPayments(statusFilter)]);
    } catch (error: any) {
      toast.error(error.message || "Could not assign plan");
    } finally {
      setSavingTenant(null);
    }
  };

  const planById = useMemo(() => new Map(plans.map((plan) => [plan.id, plan])), [plans]);

  return (
    <div className="w-full">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Payments &amp; Billing</h1>
          <p className="mt-1 text-muted-foreground">
            Record payments, manage company plans and keep subscription state in sync.
          </p>
        </div>
        <Button onClick={() => setShowForm((value) => !value)}>
          <Plus className="mr-2 h-4 w-4" /> Record payment
        </Button>
      </div>

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <p className="font-medium">
                {gateway
                  ? `Online payments ${gateway.enabled ? "enabled" : "disabled"}`
                  : "Checking gateway status…"}
              </p>
              <p className="text-sm text-muted-foreground">
                {gateway?.enabled
                  ? `${gateway.provider === "STRIPE" ? "Stripe" : "Razorpay"} · ${
                      gateway.mode === "LIVE" ? "Live" : "Test"
                    } mode · API keys configured`
                  : gateway?.manualPayPalEnabled || gateway?.manualGooglePayEnabled
                    ? `Manual payments available: ${[
                        gateway?.manualPayPalEnabled ? "PayPal" : null,
                        gateway?.manualGooglePayEnabled ? "Google Pay" : null,
                      ]
                        .filter(Boolean)
                        .join(" + ")}`
                    : "Super admins record payments manually. Configure a gateway to accept online payments."}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.push("/admin/payment-gateway")}>
            Manage gateway
          </Button>
        </CardContent>
      </Card>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Collected", summary.collected],
          ["This month", summary.monthCollected],
          ["Pending", summary.pending],
          ["Refunded", summary.refunded],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="text-2xl font-semibold">{money(Number(value))}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {showForm && (
        <Card className="mb-6 border-primary/40">
          <CardHeader className="flex flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Record a payment</CardTitle>
              <CardDescription>
                Log money received for a plan. Optionally move the company to that plan.
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setShowForm(false)} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Company</Label>
                <Select
                  value={form.tenantId || "none"}
                  onValueChange={(value) => setForm({ ...form, tenantId: value === "none" ? "" : value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select company" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No company (platform payment)</SelectItem>
                    {tenants.map((tenant) => (
                      <SelectItem key={tenant.id} value={tenant.id}>
                        {tenant.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Plan</Label>
                <Select
                  value={form.planId || "none"}
                  onValueChange={(value) => {
                    const planId = value === "none" ? "" : value;
                    const plan = planId ? planById.get(planId) : undefined;
                    setForm((current) => ({
                      ...current,
                      planId,
                      amount:
                        plan?.priceMonthly !== null && plan?.priceMonthly !== undefined
                          ? String(plan.priceMonthly)
                          : current.amount,
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select plan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No plan</SelectItem>
                    {plans.map((plan) => (
                      <SelectItem key={plan.id} value={plan.id}>
                        {plan.name}
                        {plan.priceMonthly !== null ? ` — ${money(plan.priceMonthly)}` : " — Custom"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="payment-amount">Amount (₹)</Label>
                <Input
                  id="payment-amount"
                  type="number"
                  min={0}
                  value={form.amount}
                  onChange={(event) => setForm({ ...form, amount: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(value) => setForm({ ...form, status: value })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PAID">Paid</SelectItem>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="FAILED">Failed</SelectItem>
                    <SelectItem value="REFUNDED">Refunded</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Method</Label>
                <Select value={form.method} onValueChange={(value) => setForm({ ...form, method: value })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="paypal">PayPal (manual)</SelectItem>
                    <SelectItem value="google_pay">Google Pay (manual)</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
                {form.method === "paypal" && (
                  <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    {gateway?.manualPayPalEnabled && gateway.paypalLink ? (
                      <>
                        Ask the customer to pay at{" "}
                        <a
                          className="font-medium text-primary "
                          href={gateway.paypalLink}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {gateway.paypalLink}
                        </a>
                        , then record the transaction ID below.
                      </>
                    ) : (
                      <>PayPal is not configured yet. Add a payment link in Payment Gateway settings.</>
                    )}
                  </div>
                )}
                {form.method === "google_pay" && (
                  <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    {gateway?.manualGooglePayEnabled && gateway.googlePayUpiId ? (
                      <>
                        Customer pays to UPI ID{" "}
                        <span className="font-medium text-foreground">{gateway.googlePayUpiId}</span>{" "}
                        using Google Pay or any UPI app, then record the UTR below.
                      </>
                    ) : (
                      <>Google Pay is not configured yet. Add a UPI ID in Payment Gateway settings.</>
                    )}
                  </div>
                )}
                {gateway?.manualPaymentNote &&
                  (form.method === "paypal" || form.method === "google_pay") && (
                    <p className="text-xs text-muted-foreground">{gateway.manualPaymentNote}</p>
                  )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="payment-reference">Reference / transaction ID</Label>
                <Input
                  id="payment-reference"
                  value={form.reference}
                  onChange={(event) => setForm({ ...form, reference: event.target.value })}
                  placeholder="UTR, invoice no., gateway ID"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment-notes">Notes</Label>
                <Textarea
                  id="payment-notes"
                  rows={1}
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                  placeholder="Optional internal note"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.assignPlan}
                onChange={(event) => setForm({ ...form, assignPlan: event.target.checked })}
              />
              Move the company to this plan and refresh its subscription period
            </label>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowForm(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={recordPayment} disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
                {saving ? "Saving…" : "Record payment"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="mb-6">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Payment history</CardTitle>
            <CardDescription>All payments recorded by the platform team.</CardDescription>
          </div>
          <Select value={statusFilter} onValueChange={changeFilter}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="PAID">Paid</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="FAILED">Failed</SelectItem>
              <SelectItem value="REFUNDED">Refunded</SelectItem>
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
          ) : payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDate(payment.paidAt ?? payment.createdAt)}
                      </TableCell>
                      <TableCell className="text-sm">{payment.tenantName ?? "Platform"}</TableCell>
                      <TableCell className="text-sm">{payment.planName ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm font-medium">
                        {money(payment.amount, payment.currency)}
                      </TableCell>
                      <TableCell className="text-sm capitalize">
                        {payment.method ? payment.method.replace(/_/g, " ") : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[payment.status]}>{payment.status}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {payment.status !== "PAID" && (
                            <Button size="sm" variant="ghost" onClick={() => updateStatus(payment, "PAID")}>
                              <Check className="mr-1 h-3.5 w-3.5" /> Mark paid
                            </Button>
                          )}
                          {payment.status === "PAID" && (
                            <Button size="sm" variant="ghost" onClick={() => updateStatus(payment, "REFUNDED")}>
                              Refund
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => removePayment(payment)}
                            aria-label="Delete payment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Company plans</CardTitle>
          <CardDescription>
            Assign a plan to any company. This updates their workspace plan and subscription immediately.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
          ) : companyPlans.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No companies found.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Company</TableHead>
                    <TableHead>Current plan</TableHead>
                    <TableHead>Subscription</TableHead>
                    <TableHead className="w-64">Assign plan</TableHead>
                    <TableHead className="text-right">Save</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyPlans.map((tenant) => (
                    <TableRow key={tenant.id}>
                      <TableCell className="text-sm font-medium">{tenant.name}</TableCell>
                      <TableCell className="text-sm">{tenant.planName ?? "No plan"}</TableCell>
                      <TableCell className="text-sm">
                        {tenant.subscription ? (
                          <span className="flex items-center gap-2">
                            <Badge variant="secondary">{tenant.subscription.status}</Badge>
                            <span className="text-xs text-muted-foreground">
                              renews {formatDate(tenant.subscription.currentPeriodEnd)}
                            </span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={planDraft[tenant.id] || "none"}
                          onValueChange={(value) =>
                            setPlanDraft((current) => ({ ...current, [tenant.id]: value === "none" ? "" : value }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select plan" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No plan</SelectItem>
                            {plans.map((plan) => (
                              <SelectItem key={plan.id} value={plan.id}>
                                {plan.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => saveCompanyPlan(tenant)}
                          disabled={savingTenant === tenant.id || planDraft[tenant.id] === (tenant.planId ?? "")}
                        >
                          {savingTenant === tenant.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            "Save"
                          )}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
