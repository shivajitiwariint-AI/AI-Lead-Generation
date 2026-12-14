import { isOpenLeadStatus } from "@/lib/lead-status";

/**
 * Revenue reporting helpers (Master Phase 11).
 *
 * Rules:
 *  - Only `won` leads with a recorded deal value are revenue.
 *  - Only genuine origins (live source, manual, first-party form, import,
 *    webhook) enter genuine totals. mock_demo and unknown are shown apart.
 *  - "Paid" is only counted when payment status is explicitly `paid`.
 *    Unpaid/partial won deals are reported as outstanding, never as paid.
 *  - Deal values are INR; the API/UI do not invent another currency.
 */

export const DEAL_PAYMENT_STATUSES = [
  "unpaid",
  "partial",
  "paid",
  "refunded",
  "waived",
] as const;

export type DealPaymentStatus = (typeof DEAL_PAYMENT_STATUSES)[number];

export const GENUINE_REVENUE_EXCLUDED_ORIGINS = ["mock_demo", "unknown"] as const;

export function isGenuineRevenueOrigin(origin: string | null | undefined): boolean {
  const value = String(origin ?? "unknown");
  return !(GENUINE_REVENUE_EXCLUDED_ORIGINS as readonly string[]).includes(value);
}

export function parseDealValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function formatINR(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);
}

export interface RevenueDeal {
  id: string;
  status: string;
  dataOrigin?: string | null;
  dealValue?: number | string | null;
  paymentStatus?: string | null;
  closedAt?: Date | string | null;
  createdAt?: Date | string | null;
  sourceType?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
}

export interface RevenueBucket {
  key: string;
  label: string;
  count: number;
  value: number;
}

export interface RevenueReport {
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
  excluded: {
    wonCount: number;
    wonValue: number;
    totalCount: number;
  };
  bySource: RevenueBucket[];
  byCampaign: RevenueBucket[];
  byPaymentStatus: RevenueBucket[];
  byMonth: RevenueBucket[];
}

function monthKey(value: Date | string | null | undefined): string {
  if (!value) return "unknown";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function bucketAdd(map: Map<string, RevenueBucket>, key: string, label: string, value: number) {
  const existing = map.get(key) ?? { key, label, count: 0, value: 0 };
  existing.count += 1;
  existing.value = Math.round((existing.value + value) * 100) / 100;
  map.set(key, existing);
}

export function buildRevenueReport(deals: RevenueDeal[]): RevenueReport {
  const genuineDeals = deals.filter((deal) => isGenuineRevenueOrigin(deal.dataOrigin));
  const excludedDeals = deals.filter((deal) => !isGenuineRevenueOrigin(deal.dataOrigin));

  const won = genuineDeals.filter((deal) => deal.status === "won");
  const wonWithValue = won.filter((deal) => parseDealValue(deal.dealValue) !== null);
  const wonValue = wonWithValue.reduce((sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0), 0);
  const paid = wonWithValue.filter((deal) => deal.paymentStatus === "paid");
  const paidValue = paid.reduce((sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0), 0);
  const outstanding = wonWithValue.filter(
    (deal) => deal.paymentStatus === "unpaid" || deal.paymentStatus === "partial" || !deal.paymentStatus
  );
  const outstandingValue = outstanding.reduce(
    (sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0),
    0
  );

  const pipeline = genuineDeals.filter((deal) => isOpenLeadStatus(deal.status));
  const pipelineValue = pipeline.reduce((sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0), 0);
  const lost = genuineDeals.filter(
    (deal) => deal.status === "lost" || deal.status === "disqualified"
  );
  const lostValue = lost.reduce((sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0), 0);

  const bySource = new Map<string, RevenueBucket>();
  const byCampaign = new Map<string, RevenueBucket>();
  const byPaymentStatus = new Map<string, RevenueBucket>();
  const byMonth = new Map<string, RevenueBucket>();

  for (const deal of wonWithValue) {
    const value = parseDealValue(deal.dealValue) ?? 0;
    const source = deal.sourceType?.trim() || "unknown";
    bucketAdd(bySource, source, source.replace(/_/g, " "), value);

    const campaignKey = deal.campaignId?.trim() || "__none__";
    bucketAdd(
      byCampaign,
      campaignKey,
      deal.campaignName?.trim() || "No campaign",
      value
    );

    const payment = deal.paymentStatus?.trim() || "unpaid";
    bucketAdd(byPaymentStatus, payment, payment.replace(/_/g, " "), value);

    const month = monthKey(deal.closedAt ?? deal.createdAt);
    bucketAdd(byMonth, month, month, value);
  }

  const sortByValue = (a: RevenueBucket, b: RevenueBucket) => b.value - a.value;

  return {
    currency: "INR",
    genuine: {
      wonCount: won.length,
      wonValue: Math.round(wonValue * 100) / 100,
      paidCount: paid.length,
      paidValue: Math.round(paidValue * 100) / 100,
      outstandingCount: outstanding.length,
      outstandingValue: Math.round(outstandingValue * 100) / 100,
      averageWonValue:
        wonWithValue.length > 0 ? Math.round((wonValue / wonWithValue.length) * 100) / 100 : 0,
      wonWithoutValue: won.length - wonWithValue.length,
      pipelineCount: pipeline.length,
      pipelineValue: Math.round(pipelineValue * 100) / 100,
      lostCount: lost.length,
      lostValue: Math.round(lostValue * 100) / 100,
    },
    excluded: {
      wonCount: excludedDeals.filter((deal) => deal.status === "won").length,
      wonValue: excludedDeals
        .filter((deal) => deal.status === "won")
        .reduce((sum, deal) => sum + (parseDealValue(deal.dealValue) ?? 0), 0),
      totalCount: excludedDeals.length,
    },
    bySource: Array.from(bySource.values()).sort(sortByValue),
    byCampaign: Array.from(byCampaign.values()).sort(sortByValue),
    byPaymentStatus: Array.from(byPaymentStatus.values()).sort(sortByValue),
    byMonth: Array.from(byMonth.values()).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export interface RevenueLeadInput {
  id: string;
  status: string;
  dataOrigin?: string | null;
  dealValue?: unknown;
  paymentStatus?: string | null;
  closedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

/**
 * Attach the first linked campaign as the attribution campaign. A lead can
 * be in several campaigns; attributing to the first avoids double counting.
 */
export function toRevenueDeals(params: {
  leads: RevenueLeadInput[];
  sourceByLead?: Map<string, string>;
  campaignByLead?: Map<string, { id: string; name: string }>;
}): RevenueDeal[] {
  return params.leads.map((lead) => {
    const campaign = params.campaignByLead?.get(lead.id);
    return {
      id: lead.id,
      status: lead.status,
      dataOrigin: lead.dataOrigin,
      dealValue: parseDealValue(lead.dealValue),
      paymentStatus: lead.paymentStatus,
      closedAt: lead.closedAt,
      createdAt: lead.createdAt,
      sourceType: params.sourceByLead?.get(lead.id) ?? "unknown",
      campaignId: campaign?.id ?? null,
      campaignName: campaign?.name ?? null,
    };
  });
}
