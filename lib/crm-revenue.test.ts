import { describe, expect, it } from "vitest";
import {
  isKnownLeadStatus,
  isOpenLeadStatus,
  leadStatusLabel,
  validateLeadStatusTransition,
} from "@/lib/lead-status";
import {
  buildRevenueReport,
  formatINR,
  isGenuineRevenueOrigin,
  parseDealValue,
  toRevenueDeals,
} from "@/lib/revenue";

describe("lead status transitions", () => {
  it("accepts normal forward movement and a no-op", () => {
    expect(validateLeadStatusTransition("new", "qualified").allowed).toBe(true);
    expect(validateLeadStatusTransition("qualified", "contacted").allowed).toBe(true);
    expect(validateLeadStatusTransition("contacted", "meeting_scheduled").allowed).toBe(true);
    expect(validateLeadStatusTransition("proposal", "won").allowed).toBe(true);
    expect(validateLeadStatusTransition("won", "won").allowed).toBe(true);
  });

  it("locks won and unsubscribed as terminal", () => {
    expect(validateLeadStatusTransition("won", "proposal").allowed).toBe(false);
    expect(validateLeadStatusTransition("won", "lost").allowed).toBe(false);
    expect(validateLeadStatusTransition("unsubscribed", "contacted").allowed).toBe(false);
  });

  it("only reopens lost/disqualified into nurture or a call", () => {
    expect(validateLeadStatusTransition("lost", "nurture").allowed).toBe(true);
    expect(validateLeadStatusTransition("disqualified", "contacted").allowed).toBe(true);
    expect(validateLeadStatusTransition("lost", "proposal").allowed).toBe(false);
    expect(validateLeadStatusTransition("disqualified", "won").allowed).toBe(false);
  });

  it("rejects unknown destinations but lets legacy values enter the vocabulary", () => {
    expect(validateLeadStatusTransition("new", "banana").allowed).toBe(false);
    expect(validateLeadStatusTransition("legacy_status", "qualified").allowed).toBe(true);
    expect(isKnownLeadStatus("replied")).toBe(true);
    expect(isKnownLeadStatus("legacy_status")).toBe(false);
  });

  it("knows which statuses remain in the open pipeline", () => {
    expect(isOpenLeadStatus("proposal")).toBe(true);
    expect(isOpenLeadStatus("nurture")).toBe(true);
    expect(isOpenLeadStatus("won")).toBe(false);
    expect(isOpenLeadStatus("unsubscribed")).toBe(false);
    expect(leadStatusLabel("meeting_scheduled")).toBe("Meeting Scheduled");
  });
});

describe("deal parsing", () => {
  it("parses strings/numbers and rejects invalid or negative amounts", () => {
    expect(parseDealValue("1250.555")).toBe(1250.56);
    expect(parseDealValue(4999)).toBe(4999);
    expect(parseDealValue(null)).toBeNull();
    expect(parseDealValue("")).toBeNull();
    expect(parseDealValue(-1)).toBeNull();
    expect(parseDealValue("not money")).toBeNull();
  });

  it("formats INR without inventing decimals", () => {
    expect(formatINR(4999)).toContain("4,999");
    expect(formatINR(0)).toContain("0");
  });

  it("separates genuine origins from demo/unknown", () => {
    expect(isGenuineRevenueOrigin("live_source")).toBe(true);
    expect(isGenuineRevenueOrigin("manual")).toBe(true);
    expect(isGenuineRevenueOrigin("inbound_enquiry")).toBe(true);
    expect(isGenuineRevenueOrigin("mock_demo")).toBe(false);
    expect(isGenuineRevenueOrigin("unknown")).toBe(false);
    expect(isGenuineRevenueOrigin(null)).toBe(false);
  });
});

describe("buildRevenueReport", () => {
  const deals = [
    {
      id: "won-paid",
      status: "won",
      dataOrigin: "live_source",
      dealValue: 50000,
      paymentStatus: "paid",
      closedAt: "2026-11-05T00:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
    },
    {
      id: "won-unpaid",
      status: "won",
      dataOrigin: "manual",
      dealValue: "25000",
      paymentStatus: "unpaid",
      closedAt: "2026-12-02T00:00:00.000Z",
      createdAt: "2026-11-01T00:00:00.000Z",
    },
    {
      id: "won-no-value",
      status: "won",
      dataOrigin: "inbound_enquiry",
      dealValue: null,
      paymentStatus: "unpaid",
      createdAt: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "open-proposal",
      status: "proposal",
      dataOrigin: "live_source",
      dealValue: 75000,
      paymentStatus: "unpaid",
      createdAt: "2026-12-04T00:00:00.000Z",
    },
    {
      id: "lost",
      status: "lost",
      dataOrigin: "manual",
      dealValue: 10000,
      createdAt: "2026-12-04T00:00:00.000Z",
    },
    {
      id: "mock-won",
      status: "won",
      dataOrigin: "mock_demo",
      dealValue: 999999,
      paymentStatus: "paid",
      createdAt: "2026-12-04T00:00:00.000Z",
    },
    {
      id: "unknown-won",
      status: "won",
      dataOrigin: "unknown",
      dealValue: 500000,
      paymentStatus: "paid",
      createdAt: "2026-12-04T00:00:00.000Z",
    },
  ];

  const sourceByLead = new Map([
    ["won-paid", "research"],
    ["won-unpaid", "manual"],
    ["won-no-value", "website"],
    ["open-proposal", "research"],
  ]);
  const campaignByLead = new Map([
    ["won-paid", { id: "c1", name: "Enterprise Q4" }],
    ["open-proposal", { id: "c1", name: "Enterprise Q4" }],
  ]);

  it("counts only genuine won deals with a value in genuine revenue", () => {
    const report = buildRevenueReport(
      toRevenueDeals({ leads: deals, sourceByLead, campaignByLead })
    );

    expect(report.genuine.wonCount).toBe(3);
    expect(report.genuine.wonValue).toBe(75000);
    expect(report.genuine.paidCount).toBe(1);
    expect(report.genuine.paidValue).toBe(50000);
    expect(report.genuine.outstandingCount).toBe(1);
    expect(report.genuine.outstandingValue).toBe(25000);
    expect(report.genuine.wonWithoutValue).toBe(1);
    expect(report.genuine.averageWonValue).toBe(37500);
    expect(report.genuine.pipelineCount).toBe(1);
    expect(report.genuine.pipelineValue).toBe(75000);
    expect(report.genuine.lostCount).toBe(1);
    expect(report.genuine.lostValue).toBe(10000);
  });

  it("reports demo/unknown deals separately so they cannot inflate revenue", () => {
    const report = buildRevenueReport(
      toRevenueDeals({ leads: deals, sourceByLead, campaignByLead })
    );
    expect(report.excluded.wonCount).toBe(2);
    expect(report.excluded.wonValue).toBe(1499999);
    expect(report.excluded.totalCount).toBe(2);
  });

  it("groups won revenue by source, campaign, payment state and close month", () => {
    const report = buildRevenueReport(
      toRevenueDeals({ leads: deals, sourceByLead, campaignByLead })
    );

    expect(report.bySource.map((row) => [row.key, row.value])).toEqual([
      ["research", 50000],
      ["manual", 25000],
    ]);
    expect(report.byCampaign).toEqual([
      { key: "c1", label: "Enterprise Q4", count: 1, value: 50000 },
      { key: "__none__", label: "No campaign", count: 1, value: 25000 },
    ]);
    expect(report.byPaymentStatus.map((row) => [row.key, row.value])).toEqual([
      ["paid", 50000],
      ["unpaid", 25000],
    ]);
    expect(report.byMonth.map((row) => [row.key, row.value])).toEqual([
      ["2026-11", 50000],
      ["2026-12", 25000],
    ]);
  });
});
