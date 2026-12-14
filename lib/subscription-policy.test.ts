import { describe, expect, it } from "vitest";
import {
  isFreePlan,
  isInternalExempt,
  periodEndForCycle,
  perpetualPeriodEnd,
  subscriptionWriteBlocked,
} from "@/lib/subscription-policy";

const now = new Date("2026-12-13T12:00:00.000Z");
const past = new Date("2026-12-01T00:00:00.000Z");
const future = new Date("2027-01-01T00:00:00.000Z");
const starter = { slug: "starter", priceMonthly: 1499 };
const free = { slug: "free", priceMonthly: 0 };

describe("isFreePlan / isInternalExempt", () => {
  it("detects free plans by slug or zero price", () => {
    expect(isFreePlan(free)).toBe(true);
    expect(isFreePlan(starter)).toBe(false);
    expect(isFreePlan({ slug: "enterprise", priceMonthly: null })).toBe(false);
    expect(isFreePlan(null)).toBe(false);
  });

  it("detects internal override", () => {
    expect(isInternalExempt({ entitlementsOverride: { internal: true } })).toBe(true);
    expect(isInternalExempt({ entitlementsOverride: { maxLeads: 5 } })).toBe(false);
    expect(isInternalExempt({ entitlementsOverride: null })).toBe(false);
    expect(isInternalExempt(null)).toBe(false);
  });
});

describe("subscriptionWriteBlocked", () => {
  it("never blocks legacy tenants without a subscription", () => {
    expect(subscriptionWriteBlocked(null, starter, now)).toBe(false);
    expect(subscriptionWriteBlocked(undefined, null, now)).toBe(false);
  });

  it("blocks paid subscriptions past period end", () => {
    expect(subscriptionWriteBlocked({ status: "ACTIVE", currentPeriodEnd: past }, starter, now)).toBe(true);
    expect(subscriptionWriteBlocked({ status: "TRIALING", currentPeriodEnd: past }, starter, now)).toBe(true);
    expect(subscriptionWriteBlocked({ status: "PAST_DUE", currentPeriodEnd: past }, starter, now)).toBe(true);
    expect(subscriptionWriteBlocked({ status: "ACTIVE", currentPeriodEnd: future }, starter, now)).toBe(false);
  });

  it("blocks EXPIRED/SUSPENDED/PAUSED outright", () => {
    expect(subscriptionWriteBlocked({ status: "EXPIRED", currentPeriodEnd: future }, starter, now)).toBe(true);
    expect(subscriptionWriteBlocked({ status: "SUSPENDED", currentPeriodEnd: future }, starter, now)).toBe(true);
    expect(subscriptionWriteBlocked({ status: "PAUSED", currentPeriodEnd: future }, starter, now)).toBe(true);
  });

  it("honours cancel-at-period-end until the period ends", () => {
    expect(
      subscriptionWriteBlocked({ status: "CANCELED", cancelAtPeriodEnd: true, currentPeriodEnd: future }, starter, now)
    ).toBe(false);
    expect(
      subscriptionWriteBlocked({ status: "CANCELED", cancelAtPeriodEnd: true, currentPeriodEnd: past }, starter, now)
    ).toBe(true);
    expect(
      subscriptionWriteBlocked({ status: "CANCELED", cancelAtPeriodEnd: false, currentPeriodEnd: future }, starter, now)
    ).toBe(true);
  });

  it("never blocks free or internal subscriptions by time", () => {
    expect(subscriptionWriteBlocked({ status: "ACTIVE", currentPeriodEnd: past }, free, now)).toBe(false);
    expect(
      subscriptionWriteBlocked(
        { status: "ACTIVE", currentPeriodEnd: past, entitlementsOverride: { internal: true } },
        { slug: "enterprise", priceMonthly: null },
        now
      )
    ).toBe(false);
    // …but explicit suspension still blocks even internal subs.
    expect(
      subscriptionWriteBlocked(
        { status: "SUSPENDED", currentPeriodEnd: future, entitlementsOverride: { internal: true } },
        free,
        now
      )
    ).toBe(true);
  });
});

describe("periodEndForCycle", () => {
  it("adds a month or a year for paid cycles", () => {
    expect(periodEndForCycle(starter, null, now, "monthly").toISOString()).toBe("2027-01-13T12:00:00.000Z");
    expect(periodEndForCycle(starter, null, now, "annual").getFullYear()).toBe(2027);
  });

  it("is perpetual (+100y) for free/internal", () => {
    expect(periodEndForCycle(free, null, now).getFullYear()).toBe(2126);
    expect(perpetualPeriodEnd(now).getFullYear()).toBe(2126);
  });
});
