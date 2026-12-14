"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { IndianRupee, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { DEAL_PAYMENT_STATUSES, formatINR, parseDealValue } from "@/lib/revenue";

const PAYMENT_LABELS: Record<string, string> = {
  unpaid: "Unpaid",
  partial: "Partially paid",
  paid: "Paid",
  refunded: "Refunded",
  waived: "Waived",
};

function toDateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

export function LeadDealPanel({
  leadId,
  status,
  initialDealValue,
  initialPaymentStatus,
  initialExpectedCloseDate,
  initialClosedAt,
  initialLostReason,
}: {
  leadId: string;
  status: string;
  initialDealValue: string | number | null;
  initialPaymentStatus: string;
  initialExpectedCloseDate: string | null;
  initialClosedAt: string | null;
  initialLostReason: string | null;
}) {
  const router = useRouter();
  const [dealValue, setDealValue] = useState(
    initialDealValue === null || initialDealValue === undefined ? "" : String(initialDealValue)
  );
  const [paymentStatus, setPaymentStatus] = useState(initialPaymentStatus || "unpaid");
  const [expectedCloseDate, setExpectedCloseDate] = useState(
    toDateInput(initialExpectedCloseDate)
  );
  const [lostReason, setLostReason] = useState(initialLostReason ?? "");
  const [busy, setBusy] = useState(false);

  const amount = dealValue.trim() === "" ? null : Number(dealValue);
  const initialAmount = parseDealValue(initialDealValue);

  const save = async () => {
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      toast.error("Enter a valid deal amount");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealValue: amount === null ? null : Math.round(amount * 100) / 100,
          paymentStatus,
          expectedCloseDate: expectedCloseDate || null,
          lostReason: lostReason.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Could not save the deal");
      toast.success("Deal updated");
      router.refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not save the deal");
    } finally {
      setBusy(false);
    }
  };

  const changed =
    initialAmount !== amount ||
    (initialPaymentStatus || "unpaid") !== paymentStatus ||
    toDateInput(initialExpectedCloseDate) !== expectedCloseDate ||
    (initialLostReason ?? "") !== lostReason.trim();

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <IndianRupee className="h-5 w-5 text-primary" /> Deal &amp; revenue
        </CardTitle>
        <CardDescription>
          Recorded amounts only. Revenue counts when this lead is marked won and its origin is
          genuine (not demo/unknown).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Recorded deal value
            </p>
            <p className="text-xl font-semibold">
              {amount !== null && Number.isFinite(amount) && amount > 0
                ? formatINR(amount)
                : "No amount yet"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {PAYMENT_LABELS[paymentStatus] ?? paymentStatus}
              {initialClosedAt
                ? ` · closed ${new Date(initialClosedAt).toLocaleDateString()}`
                : expectedCloseDate
                  ? ` · expected ${new Date(expectedCloseDate).toLocaleDateString()}`
                  : ""}
            </p>
          </div>
          {status === "won" && (amount === null || amount <= 0) && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-800 dark:text-amber-200">
              Won without an amount — add it for revenue reporting.
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="deal-value">Deal amount (INR)</Label>
            <Input
              id="deal-value"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 4999"
              value={dealValue}
              onChange={(event) => setDealValue(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deal-close-date">Expected close date</Label>
            <Input
              id="deal-close-date"
              type="date"
              value={expectedCloseDate}
              onChange={(event) => setExpectedCloseDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Payment status</Label>
            <Select value={paymentStatus} onValueChange={setPaymentStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEAL_PAYMENT_STATUSES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {PAYMENT_LABELS[option] ?? option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lost-reason">Lost reason</Label>
            <Textarea
              id="lost-reason"
              rows={2}
              maxLength={300}
              placeholder="Budget, timing, competitor, no response…"
              value={lostReason}
              onChange={(event) => setLostReason(event.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {amount !== null && amount > 0
              ? `Counts as ${formatINR(amount)} ${
                  paymentStatus === "paid" ? "paid" : "outstanding"
                } once won.`
              : "Only recorded amounts appear in revenue — nothing is estimated."}
          </p>
          <Button size="sm" onClick={save} disabled={busy || !changed}>
            {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save deal
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
