import { describe, expect, it } from "vitest";
import {
  evaluateAiQuota,
  normalizeQuota,
  quotaExhausted,
  quotaMessage,
  strictestLimit,
} from "@/lib/ai-quota";

describe("normalizeQuota", () => {
  it("treats null, missing, non-finite and negative as unlimited", () => {
    expect(normalizeQuota(null)).toBeNull();
    expect(normalizeQuota(undefined)).toBeNull();
    expect(normalizeQuota("")).toBeNull();
    expect(normalizeQuota("nope")).toBeNull();
    expect(normalizeQuota(-1)).toBeNull();
    expect(normalizeQuota(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("preserves an explicit zero and floors positives", () => {
    expect(normalizeQuota(0)).toBe(0);
    expect(normalizeQuota("0")).toBe(0);
    expect(normalizeQuota(10.9)).toBe(10);
    expect(normalizeQuota("500")).toBe(500);
  });
});

describe("quotaExhausted", () => {
  it("never exhausts an unlimited quota", () => {
    expect(quotaExhausted(null, 1_000_000)).toBe(false);
  });

  it("exhausts at or above the limit, including zero", () => {
    expect(quotaExhausted(0, 0)).toBe(true);
    expect(quotaExhausted(5, 4)).toBe(false);
    expect(quotaExhausted(5, 5)).toBe(true);
    expect(quotaExhausted(5, 6)).toBe(true);
  });
});

describe("strictestLimit", () => {
  it("returns the smallest defined limit and ignores unlimited sides", () => {
    expect(strictestLimit(100, 50, null)).toBe(50);
    expect(strictestLimit(null, undefined)).toBeNull();
    expect(strictestLimit(0, 100)).toBe(0);
  });
});

describe("evaluateAiQuota", () => {
  it("reports the exhausted dimension", () => {
    expect(
      evaluateAiQuota({ requestLimit: 10, tokenLimit: null, usedRequests: 10, usedTokens: 0 })
    ).toMatchObject({ exhausted: true, reason: "requests", tokenExhausted: false });
    expect(
      evaluateAiQuota({ requestLimit: null, tokenLimit: 1000, usedRequests: 0, usedTokens: 1000 })
    ).toMatchObject({ exhausted: true, reason: "tokens" });
    expect(
      evaluateAiQuota({ requestLimit: 10, tokenLimit: 1000, usedRequests: 9, usedTokens: 999 })
    ).toMatchObject({ exhausted: false, reason: null });
  });

  it("treats an explicit zero request quota as exhausted", () => {
    expect(
      evaluateAiQuota({ requestLimit: 0, tokenLimit: null, usedRequests: 0, usedTokens: 0 }).exhausted
    ).toBe(true);
  });

  it("does not exhaust unlimited quotas", () => {
    expect(
      evaluateAiQuota({ requestLimit: null, tokenLimit: null, usedRequests: 999, usedTokens: 9_999 })
        .exhausted
    ).toBe(false);
  });
});

describe("quotaMessage", () => {
  it("explains each reason without claiming success", () => {
    expect(quotaMessage("requests")).toMatch(/request quota/i);
    expect(quotaMessage("tokens")).toMatch(/token quota/i);
    expect(quotaMessage(null)).toMatch(/limit/i);
  });
});
