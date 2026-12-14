import { describe, expect, it } from "vitest";
import {
  classifyHttpFailure,
  summarizeIntegrationHealth,
  type IntegrationStatus,
} from "@/lib/integration-status";

describe("classifyHttpFailure", () => {
  it("distinguishes auth, rate limits, quota, billing, disabled and permission failures", () => {
    expect(classifyHttpFailure({ httpStatus: 401 }).status).toBe("UNAUTHORIZED");
    expect(classifyHttpFailure({ httpStatus: 429 }).status).toBe("RATE_LIMITED");
    expect(
      classifyHttpFailure({ httpStatus: 403, providerMessage: "daily limit exceeded" }).status
    ).toBe("QUOTA_EXCEEDED");
    expect(
      classifyHttpFailure({ httpStatus: 403, providerMessage: "billing must be enabled" }).status
    ).toBe("BILLING_REQUIRED");
    expect(classifyHttpFailure({ httpStatus: 403, reasons: ["SERVICE_DISABLED"] }).status).toBe(
      "DISABLED"
    );
    expect(classifyHttpFailure({ httpStatus: 403, reasons: ["ACCESS_DENIED"] }).status).toBe(
      "PERMISSION_DENIED"
    );
    expect(classifyHttpFailure({ httpStatus: 404 }).status).toBe("MODEL_UNAVAILABLE");
    expect(classifyHttpFailure({ httpStatus: 503 }).status).toBe("CONNECTION_FAILED");
  });
});

describe("summarizeIntegrationHealth", () => {
  const statuses: IntegrationStatus[] = [
    "CONNECTED",
    "CONNECTED",
    "CONFIGURED",
    "PERMISSION_DENIED",
    "RATE_LIMITED",
    "DISABLED",
    "NOT_CONFIGURED",
  ];

  it("separates verified from configured and failed", () => {
    const summary = summarizeIntegrationHealth(statuses, "2026-12-13T10:00:00.000Z");
    expect(summary.total).toBe(7);
    expect(summary.configured).toBe(6);
    expect(summary.verified).toBe(2);
    expect(summary.failed).toBe(2);
    expect(summary.notTested).toBe(1);
    expect(summary.disabled).toBe(1);
    expect(summary.notConfigured).toBe(1);
    expect(summary.lastCheckedAt).toBe("2026-12-13T10:00:00.000Z");
  });

  it("never counts a configured-but-untested provider as verified", () => {
    const summary = summarizeIntegrationHealth(["CONFIGURED", "NOT_TESTED"]);
    expect(summary.verified).toBe(0);
    expect(summary.notTested).toBe(2);
  });
});
