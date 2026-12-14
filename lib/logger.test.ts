import { describe, expect, it } from "vitest";
import { formatLogLine, redactValue } from "@/lib/logger";

describe("redactValue", () => {
  it("redacts sensitive keys at any depth", () => {
    const redacted = redactValue({
      tenantId: "t1",
      password: "hunter2",
      nested: { accessToken: "abc", apiKey: "k", safe: "ok" },
      list: [{ clientSecret: "s", name: "Asha" }],
      authorization: "Bearer x",
    }) as any;
    expect(redacted.tenantId).toBe("t1");
    expect(redacted.password).toBe("[redacted]");
    expect(redacted.nested.accessToken).toBe("[redacted]");
    expect(redacted.nested.apiKey).toBe("[redacted]");
    expect(redacted.nested.safe).toBe("ok");
    expect(redacted.list[0].clientSecret).toBe("[redacted]");
    expect(redacted.list[0].name).toBe("Asha");
    expect(redacted.authorization).toBe("[redacted]");
  });

  it("handles circular references, dates and errors", () => {
    const circular: any = { name: "x" };
    circular.self = circular;
    const redacted = redactValue(circular) as any;
    expect(redacted.self).toBe("[circular]");

    expect(redactValue(new Date("2026-12-13T00:00:00Z"))).toBe("2026-12-13T00:00:00.000Z");

    const error = redactValue(new Error("boom")) as any;
    expect(error.message).toBe("boom");
    expect(error.name).toBe("Error");
  });

  it("truncates long strings and deep structures", () => {
    const long = redactValue("x".repeat(5000)) as string;
    expect(long.length).toBeLessThan(2100);
    expect(long.endsWith("…")).toBe(true);

    let deep: any = { value: "bottom" };
    for (let i = 0; i < 10; i++) deep = { next: deep };
    expect(JSON.stringify(redactValue(deep))).toContain("[truncated]");
  });
});

describe("formatLogLine", () => {
  it("emits one parseable JSON line with level, time, message and redacted context", () => {
    const line = formatLogLine(
      "error",
      "webhook failed",
      { provider: "whatsapp", secret: "never-log", detail: { token: "t" } },
      new Date("2026-12-13T10:00:00Z")
    );
    expect(line.includes("\n")).toBe(false);
    const parsed = JSON.parse(line);
    expect(parsed.level).toBe("error");
    expect(parsed.time).toBe("2026-12-13T10:00:00.000Z");
    expect(parsed.msg).toBe("webhook failed");
    expect(parsed.context.provider).toBe("whatsapp");
    expect(parsed.context.secret).toBe("[redacted]");
    expect(parsed.context.detail.token).toBe("[redacted]");
    expect(line).not.toContain("never-log");
  });

  it("omits empty context", () => {
    const parsed = JSON.parse(formatLogLine("info", "hello", {}));
    expect(parsed.context).toBeUndefined();
  });
});
