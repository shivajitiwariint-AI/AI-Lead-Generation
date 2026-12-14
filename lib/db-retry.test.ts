import { describe, expect, it, vi } from "vitest";
import { isRetryableDbError, withDbRetry } from "@/lib/db-retry";

describe("isRetryableDbError", () => {
  it("recognizes transient lock/conflict errors", () => {
    expect(isRetryableDbError(new Error("Deadlock found when trying to get lock"))).toBe(true);
    expect(isRetryableDbError(new Error("Lock wait timeout exceeded"))).toBe(true);
    expect(isRetryableDbError({ code: "P2034" })).toBe(true);
    expect(isRetryableDbError({ code: "9007" })).toBe(true);
    expect(isRetryableDbError(new Error("Write conflict, retry statement"))).toBe(true);
  });

  it("never retries validation or business errors", () => {
    expect(isRetryableDbError(new Error("Monthly AI request quota is used up"))).toBe(false);
    expect(isRetryableDbError({ code: "P2002" })).toBe(false);
    expect(isRetryableDbError(null)).toBe(false);
  });
});

describe("withDbRetry", () => {
  it("retries a transient failure and returns the result", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("Deadlock found"))
      .mockResolvedValueOnce("ok");
    await expect(withDbRetry(fn, { baseDelayMs: 1 })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up after the attempt limit", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("Lock wait timeout exceeded"));
    await expect(withDbRetry(fn, { attempts: 2, baseDelayMs: 1 })).rejects.toThrow(/Lock wait/);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient errors", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("Quota exceeded"));
    await expect(withDbRetry(fn, { baseDelayMs: 1 })).rejects.toThrow(/Quota/);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
