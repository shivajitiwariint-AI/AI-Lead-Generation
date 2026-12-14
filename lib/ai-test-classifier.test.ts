import { describe, expect, it } from "vitest";
import { classifyAiError, sanitizeAiError } from "@/lib/ai-test-classifier";

describe("sanitizeAiError", () => {
  it("removes key-like strings and bearer tokens", () => {
    const cleaned = sanitizeAiError(
      "Request failed for sk-abcdef1234567890 with Bearer eyJhbGciOi.payload.sig\u0000"
    );
    expect(cleaned).not.toContain("sk-abcdef1234567890");
    expect(cleaned).not.toContain("eyJhbGciOi");
    expect(cleaned).toContain("[redacted]");
    expect(cleaned).not.toContain("\u0000");
  });

  it("returns null for empty input", () => {
    expect(sanitizeAiError(null)).toBeNull();
    expect(sanitizeAiError("   ")).toBeNull();
  });
});

describe("classifyAiError", () => {
  it("maps authentication failures", () => {
    expect(classifyAiError("401 Unauthorized: invalid api key").status).toBe("UNAUTHORIZED");
    expect(classifyAiError("Incorrect API key provided").status).toBe("UNAUTHORIZED");
  });

  it("maps permission and billing failures", () => {
    expect(classifyAiError("403 Forbidden: permission denied").status).toBe("PERMISSION_DENIED");
    expect(classifyAiError("Your credit balance is too low").status).toBe("BILLING_REQUIRED");
    expect(classifyAiError("insufficient_quota").status).toBe("BILLING_REQUIRED");
  });

  it("maps rate limits and quotas distinctly", () => {
    expect(classifyAiError("429 Too Many Requests: rate limit reached").status).toBe("RATE_LIMITED");
    expect(classifyAiError("You exceeded your current quota").status).toBe("QUOTA_EXCEEDED");
  });

  it("maps model availability and network failures", () => {
    expect(classifyAiError("404 model gpt-x does not exist").status).toBe("MODEL_UNAVAILABLE");
    expect(classifyAiError("ETIMEDOUT while connecting").status).toBe("NETWORK_ERROR");
    expect(classifyAiError("fetch failed: ENOTFOUND api.example.com").status).toBe("NETWORK_ERROR");
  });

  it("reports disabled providers and unknown errors honestly", () => {
    expect(classifyAiError("Provider is disabled").status).toBe("DISABLED");
    expect(classifyAiError("something odd happened").status).toBe("CONNECTION_FAILED");
    expect(classifyAiError(null).status).toBe("CONNECTION_FAILED");
  });

  it("never returns CONNECTED for an error", () => {
    const samples = ["401", "429", "quota", "billing", "timeout", "model not found", ""];
    for (const sample of samples) {
      expect(classifyAiError(sample).status).not.toBe("CONNECTED");
    }
  });
});
