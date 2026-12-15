import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { isPublicIp, validateWebsiteUrl } from "./website-probe";

describe("public IP classification", () => {
  it("accepts public addresses", () => {
    expect(isPublicIp("8.8.8.8")).toBe(true);
    expect(isPublicIp("1.1.1.1")).toBe(true);
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
    expect(isPublicIp("::ffff:8.8.8.8")).toBe(true);
  });

  it("blocks private, loopback, link-local and reserved ranges", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "198.51.100.1",
      "::1",
      "fe80::1",
      "fd00::1",
      "ff02::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
    expect(isPublicIp("172.32.0.1")).toBe(true);
  });
});

describe("website URL validation", () => {
  it("accepts public HTTPS URLs", () => {
    expect(validateWebsiteUrl("https://example.com/path?q=1")).toMatchObject({ ok: true });
    expect(validateWebsiteUrl("https://8.8.8.8/")).toMatchObject({ ok: true });
  });

  it("rejects HTTP, credentials, private hosts and odd ports", () => {
    expect(validateWebsiteUrl("http://example.com")).toMatchObject({ ok: false, code: "HTTPS_REQUIRED" });
    expect(validateWebsiteUrl("https://user:pass@example.com")).toMatchObject({ ok: false });
    expect(validateWebsiteUrl("https://localhost/admin")).toMatchObject({ ok: false, code: "PRIVATE_HOST" });
    expect(validateWebsiteUrl("https://db.internal/")).toMatchObject({ ok: false, code: "PRIVATE_HOST" });
    expect(validateWebsiteUrl("https://10.0.0.5/")).toMatchObject({ ok: false, code: "PRIVATE_ADDRESS" });
    expect(validateWebsiteUrl("https://example.com:8443/")).toMatchObject({ ok: false });
    expect(validateWebsiteUrl("not a url")).toMatchObject({ ok: false });
  });

  it("probe script --validate mirrors the same decisions", () => {
    const run = (payload: unknown) => {
      const res = spawnSync(process.execPath, ["scripts/lighthouse_probe.mjs", "--validate"], {
        input: JSON.stringify(payload),
        encoding: "utf8",
        timeout: 30_000,
      });
      return JSON.parse(res.stdout || "{}");
    };
    expect(run({ url: "https://example.com" })).toMatchObject({ ok: true, mode: "validate" });
    expect(run({ url: "http://example.com" })).toMatchObject({ ok: false, error: { code: "HTTPS_REQUIRED" } });
    expect(run({ url: "https://127.0.0.1/admin" })).toMatchObject({ ok: false, error: { code: "PRIVATE_ADDRESS" } });
  });
});
