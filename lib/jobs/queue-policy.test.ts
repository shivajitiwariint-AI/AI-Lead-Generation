import { describe, expect, it } from "vitest";
import {
  backoffMs,
  canReplay,
  getJobTimeoutMs,
  getLeaseMs,
  isLeaseExpired,
  nextStatusAfterFailure,
} from "@/lib/jobs/queue-policy";

describe("backoffMs", () => {
  it("doubles from 4 minutes and caps at 60", () => {
    expect(backoffMs(1)).toBe(4 * 60 * 1000);
    expect(backoffMs(2)).toBe(8 * 60 * 1000);
    expect(backoffMs(3)).toBe(16 * 60 * 1000);
    expect(backoffMs(10)).toBe(60 * 60 * 1000);
    expect(backoffMs(0)).toBe(4 * 60 * 1000);
  });
});

describe("nextStatusAfterFailure", () => {
  it("retries until attempts are exhausted, then dead-letters", () => {
    expect(nextStatusAfterFailure(1, 3)).toBe("pending");
    expect(nextStatusAfterFailure(2, 3)).toBe("pending");
    expect(nextStatusAfterFailure(3, 3)).toBe("dead_letter");
    expect(nextStatusAfterFailure(5, 3)).toBe("dead_letter");
    expect(nextStatusAfterFailure(1, 1)).toBe("dead_letter");
  });
});

describe("isLeaseExpired", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");

  it("treats null leases (legacy running jobs) as stale", () => {
    expect(isLeaseExpired(null, now)).toBe(true);
    expect(isLeaseExpired(undefined, now)).toBe(true);
  });

  it("compares expiry against now", () => {
    expect(isLeaseExpired(new Date("2026-12-12T11:59:00.000Z"), now)).toBe(true);
    expect(isLeaseExpired(new Date("2026-12-12T12:01:00.000Z"), now)).toBe(false);
    expect(isLeaseExpired("2026-12-12T12:01:00.000Z", now)).toBe(false);
  });
});

describe("canReplay", () => {
  it("allows replay only from failed/dead-letter", () => {
    expect(canReplay("failed")).toBe(true);
    expect(canReplay("dead_letter")).toBe(true);
    expect(canReplay("completed")).toBe(false);
    expect(canReplay("pending")).toBe(false);
    expect(canReplay("running")).toBe(false);
  });
});

describe("env parsing", () => {
  it("defaults lease/timeout and rejects junk", () => {
    expect(getLeaseMs({})).toBe(120_000);
    expect(getLeaseMs({ JOB_LEASE_MS: "60000" })).toBe(60_000);
    expect(getLeaseMs({ JOB_LEASE_MS: "10" })).toBe(120_000);
    expect(getJobTimeoutMs({})).toBe(600_000);
    expect(getJobTimeoutMs({ JOB_TIMEOUT_MS: "30000" })).toBe(30_000);
    expect(getJobTimeoutMs({ JOB_TIMEOUT_MS: "junk" })).toBe(600_000);
  });
});
