import { describe, expect, it, vi } from "vitest";
import {
  classifyHttpFailure,
  probeDataSource,
  sanitizeProviderMessage,
} from "@/lib/data-source-health";

const SECRET = "super-secret-key-value";

function fakeFetch(response: { status: number; body: unknown }) {
  return vi.fn(async () =>
    new Response(typeof response.body === "string" ? response.body : JSON.stringify(response.body), {
      status: response.status,
      headers: { "content-type": "application/json" },
    })
  ) as unknown as typeof fetch;
}

describe("sanitizeProviderMessage", () => {
  it("removes the secret, key query params and control characters", () => {
    const message = `Bad key ${SECRET} at https://x.test/?key=${SECRET}&q=1\u0000 please`;
    const clean = sanitizeProviderMessage(message, SECRET);
    expect(clean).not.toContain(SECRET);
    expect(clean).toContain("[redacted]");
    expect(clean).not.toContain("\u0000");
  });
});

describe("classifyHttpFailure", () => {
  it("distinguishes auth, quota, billing, disabled and generic denials", () => {
    expect(classifyHttpFailure({ httpStatus: 401 }).status).toBe("UNAUTHORIZED");
    expect(classifyHttpFailure({ httpStatus: 429 }).status).toBe("RATE_LIMITED");
    expect(
      classifyHttpFailure({ httpStatus: 403, providerMessage: "Quota exceeded for quota metric" }).status
    ).toBe("QUOTA_EXCEEDED");
    expect(
      classifyHttpFailure({ httpStatus: 403, providerMessage: "Billing must be enabled" }).status
    ).toBe("BILLING_REQUIRED");
    expect(
      classifyHttpFailure({ httpStatus: 403, reasons: ["SERVICE_DISABLED"] }).status
    ).toBe("DISABLED");
    expect(classifyHttpFailure({ httpStatus: 403, reasons: ["ACCESS_DENIED"] }).status).toBe(
      "PERMISSION_DENIED"
    );
    expect(classifyHttpFailure({ httpStatus: 503 }).status).toBe("CONNECTION_FAILED");
  });
});

describe("probeDataSource", () => {
  const now = new Date("2026-12-13T10:00:00Z");

  it("reports NOT_CONFIGURED without a key", async () => {
    const result = await probeDataSource({ providerKey: "google_places", secret: null, now });
    expect(result.status).toBe("NOT_CONFIGURED");
    expect(result.httpStatus).toBeNull();
    expect(result.billableCall).toBe(false);
  });

  it("maps a Places 403 ACCESS_DENIED to PERMISSION_DENIED with a resolution", async () => {
    const fetchImpl = fakeFetch({
      status: 403,
      body: {
        error: {
          code: 403,
          status: "PERMISSION_DENIED",
          message: "Permission denied on the service.",
          details: [{ reason: "ACCESS_DENIED" }],
        },
      },
    });
    const result = await probeDataSource({
      providerKey: "google_places",
      secret: SECRET,
      fetchImpl,
      now,
    });
    expect(result.status).toBe("PERMISSION_DENIED");
    expect(result.httpStatus).toBe(403);
    expect(result.recommendation).toMatch(/Places API \(New\)/);
    expect(result.message).toContain("ACCESS_DENIED");
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it("does not count HTTP 400 as verified Places access", async () => {
    const fetchImpl = fakeFetch({
      status: 400,
      body: {
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message: "Request contains an invalid argument.",
        },
      },
    });
    const result = await probeDataSource({
      providerKey: "google_places",
      secret: SECRET,
      fetchImpl,
      now,
    });
    expect(result.status).not.toBe("CONNECTED");
    const live = fakeFetch({status:200,body:{places:[{id:"sample"}]}});
    const verified = await probeDataSource({providerKey:"google_places",secret:SECRET,fetchImpl:live,now});
    expect(verified.status).toBe("CONNECTED");
    expect(result.billableCall).toBe(false);
  });

  it("reports Hunter plan and quota on success", async () => {
    const fetchImpl = fakeFetch({
      status: 200,
      body: {
        data: {
          plan_name: "Free",
          requests: { credits: { available: 50, remaining: 50 }, searches: { remaining: 50 } },
        },
      },
    });
    const result = await probeDataSource({ providerKey: "hunter", secret: SECRET, fetchImpl, now });
    expect(result.status).toBe("CONNECTED");
    expect(result.quota).toMatchObject({ plan: "Free", creditsAvailable: 50, creditsRemaining: 50 });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it("reports Apollo auth success from the health endpoint", async () => {
    const fetchImpl = fakeFetch({ status: 200, body: { is_logged_in: true } });
    const result = await probeDataSource({ providerKey: "apollo", secret: SECRET, fetchImpl, now });
    expect(result.status).toBe("CONNECTED");
    expect(result.message).toContain("logged_in=true");
  });

  it("maps 401 and 429 responses", async () => {
    const unauthorized = await probeDataSource({
      providerKey: "apollo",
      secret: SECRET,
      fetchImpl: fakeFetch({ status: 401, body: { error: "invalid api key" } }),
      now,
    });
    expect(unauthorized.status).toBe("UNAUTHORIZED");

    const quota = await probeDataSource({
      providerKey: "hunter",
      secret: SECRET,
      fetchImpl: fakeFetch({ status: 429, body: { errors: [{ code: "rate_limit" }] } }),
      now,
    });
    expect(quota.status).toBe("RATE_LIMITED");
  });

  it("reports network failures honestly", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("getaddrinfo ENOTFOUND api.example");
    }) as unknown as typeof fetch;
    const result = await probeDataSource({
      providerKey: "pagespeed",
      secret: SECRET,
      fetchImpl,
      now,
    });
    expect(result.status).toBe("CONNECTION_FAILED");
    expect(result.httpStatus).toBeNull();
    expect(result.message).toContain("Could not reach the provider");
  });

  it("never claims CONNECTED for providers without a safe probe", async () => {
    const result = await probeDataSource({ providerKey: "builtwith", secret: SECRET, now });
    expect(result.status).toBe("CONFIGURED");
    expect(result.httpStatus).toBeNull();
  });
});
