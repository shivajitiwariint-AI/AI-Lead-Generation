import { describe, expect, it } from "vitest";
import {
  OVERTURE_DEFAULT_RELEASE,
  OVERTURE_DEFAULT_TIMEOUT_MS,
  effectiveOvertureStatus,
  overtureFingerprint,
  overtureJobInputSchema,
  sanitizeOvertureError,
} from "./overture-jobs";

const valid = {
  bbox: { minLon: 77.28, minLat: 28.5, maxLon: 77.5, maxLat: 28.66 },
  country: "in",
  locality: "Noida",
  categories: ["software_development"],
  maxResults: 10,
  release: OVERTURE_DEFAULT_RELEASE,
  timeoutMs: OVERTURE_DEFAULT_TIMEOUT_MS,
  authorized: true,
};

describe("overture job input schema", () => {
  it("accepts a bounded request and normalizes country/defaults", () => {
    const parsed = overtureJobInputSchema.parse(valid);
    expect(parsed.country).toBe("IN");
    const minimal = overtureJobInputSchema.parse({
      bbox: valid.bbox,
      authorized: true,
    });
    expect(minimal.maxResults).toBe(20);
    expect(minimal.timeoutMs).toBe(OVERTURE_DEFAULT_TIMEOUT_MS);
    expect(minimal.release).toBe(OVERTURE_DEFAULT_RELEASE);
    expect(minimal.categories).toEqual([]);
    expect(minimal.icpIds).toEqual([]);
  });

  it("rejects unbounded, malformed or unauthorized requests", () => {
    const bad = [
      { ...valid, bbox: { minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 } },
      { ...valid, bbox: { minLon: 77.5, minLat: 28.5, maxLon: 77.28, maxLat: 28.66 } },
      { ...valid, maxResults: 999 },
      { ...valid, maxResults: 0 },
      { ...valid, timeoutMs: 999999 },
      { ...valid, timeoutMs: 1000 },
      { ...valid, release: "latest" },
      { ...valid, country: "IND" },
      { ...valid, categories: Array.from({ length: 11 }, (_, i) => `category_${i}`) },
      { ...valid, categories: ["Bad Category!"] },
      { ...valid, authorized: false },
    ];
    for (const payload of bad) {
      expect(overtureJobInputSchema.safeParse(payload).success).toBe(false);
    }
  });

  it("rejects a client-supplied tenantId and unknown fields", () => {
    expect(overtureJobInputSchema.safeParse({ ...valid, tenantId: "someone-else" }).success).toBe(false);
    expect(overtureJobInputSchema.safeParse({ ...valid, unexpected: 1 }).success).toBe(false);
  });
});

describe("overture fingerprint", () => {
  it("is stable for identical logical requests regardless of category order", () => {
    const a = overtureJobInputSchema.parse({ ...valid, categories: ["b_cat", "a_cat"] });
    const b = overtureJobInputSchema.parse({ ...valid, categories: ["a_cat", "b_cat"] });
    expect(overtureFingerprint(a)).toBe(overtureFingerprint(b));
  });

  it("changes when the query identity changes", () => {
    const a = overtureJobInputSchema.parse(valid);
    const b = overtureJobInputSchema.parse({ ...valid, locality: "Delhi" });
    expect(overtureFingerprint(a)).not.toBe(overtureFingerprint(b));
  });
});

describe("effective status and error sanitization", () => {
  const past = new Date(Date.now() - 1000).toISOString();

  it("reports a pending job past expiry as expired", () => {
    expect(
      effectiveOvertureStatus({ status: "pending", payload: { expiresAt: past } })
    ).toBe("expired");
    expect(
      effectiveOvertureStatus({
        status: "pending",
        payload: { expiresAt: new Date(Date.now() + 60000).toISOString() },
      })
    ).toBe("pending");
  });

  it("keeps expiry meaning after the cancelled transition", () => {
    expect(
      effectiveOvertureStatus({ status: "cancelled", error: "Job expired before execution" })
    ).toBe("expired");
    expect(
      effectiveOvertureStatus({ status: "cancelled", error: "Cancelled by user" })
    ).toBe("cancelled");
    expect(effectiveOvertureStatus({ status: "running", payload: {} })).toBe("running");
  });

  it("redacts key-like material and truncates errors", () => {
    const out = sanitizeOvertureError("failed Bearer abcdefghij sk-12345678token " + "x".repeat(500));
    expect(out).not.toContain("abcdefghij");
    expect(out).not.toContain("sk-12345678");
    expect((out ?? "").length).toBeLessThanOrEqual(400);
    expect(sanitizeOvertureError(null)).toBeNull();
  });
});
