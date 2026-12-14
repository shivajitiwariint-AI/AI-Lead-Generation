import { describe, expect, it } from "vitest";
import {
  emailContentHash,
  getDailyEmailCap,
  simulatedEmailAllowed,
  startOfUtcDay,
  stableStringify,
} from "@/lib/email-policy";

describe("emailContentHash (approval binding)", () => {
  const base = {
    toAddress: "Lead@Example.com",
    subject: "Hello",
    body: "Body text",
    attachments: [{ name: "a.pdf", url: "https://example.com/a.pdf" }],
  };

  it("is stable for identical content (recipient case-insensitive)", () => {
    expect(emailContentHash(base)).toBe(emailContentHash({ ...base, toAddress: "lead@example.com" }));
  });

  it("changes when recipient, subject, body, or attachments change", () => {
    const h = emailContentHash(base);
    expect(emailContentHash({ ...base, toAddress: "other@example.com" })).not.toBe(h);
    expect(emailContentHash({ ...base, subject: "Changed" })).not.toBe(h);
    expect(emailContentHash({ ...base, body: "Changed body" })).not.toBe(h);
    expect(emailContentHash({ ...base, attachments: [] })).not.toBe(h);
    expect(
      emailContentHash({ ...base, attachments: [{ name: "b.pdf", url: "https://example.com/a.pdf" }] })
    ).not.toBe(h);
  });

  it("ignores object key order in attachments", () => {
    const a = emailContentHash({ ...base, attachments: [{ name: "a.pdf", url: "u" }] });
    const b = emailContentHash({ ...base, attachments: [{ url: "u", name: "a.pdf" }] } as any);
    expect(a).toBe(b);
  });
});

describe("stableStringify", () => {
  it("sorts keys recursively", () => {
    expect(stableStringify({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
  });
});

describe("daily cap", () => {
  it("defaults to the pilot cap of 10", () => {
    expect(getDailyEmailCap({})).toBe(10);
    expect(getDailyEmailCap({ EMAIL_DAILY_CAP_PER_TENANT: "" })).toBe(10);
  });

  it("honours explicit values including 0 (block all)", () => {
    expect(getDailyEmailCap({ EMAIL_DAILY_CAP_PER_TENANT: "25" })).toBe(25);
    expect(getDailyEmailCap({ EMAIL_DAILY_CAP_PER_TENANT: "0" })).toBe(0);
  });

  it("falls back to default on junk/negative", () => {
    expect(getDailyEmailCap({ EMAIL_DAILY_CAP_PER_TENANT: "abc" })).toBe(10);
    expect(getDailyEmailCap({ EMAIL_DAILY_CAP_PER_TENANT: "-3" })).toBe(10);
  });
});

describe("simulated email gate", () => {
  it("is off unless explicitly enabled", () => {
    expect(simulatedEmailAllowed({})).toBe(false);
    expect(simulatedEmailAllowed({ ALLOW_SIMULATED_EMAIL: "false" })).toBe(false);
    expect(simulatedEmailAllowed({ ALLOW_SIMULATED_EMAIL: "1" })).toBe(false);
    expect(simulatedEmailAllowed({ ALLOW_SIMULATED_EMAIL: "true" })).toBe(true);
    expect(simulatedEmailAllowed({ ALLOW_SIMULATED_EMAIL: " True " })).toBe(true);
  });
});

describe("startOfUtcDay", () => {
  it("zeroes UTC time", () => {
    expect(startOfUtcDay(new Date("2026-12-12T23:59:59.999Z")).toISOString()).toBe(
      "2026-12-12T00:00:00.000Z"
    );
  });
});
