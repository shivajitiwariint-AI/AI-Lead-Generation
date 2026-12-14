import { describe, expect, it } from "vitest";
import { isSecureAuthUrl } from "@/lib/auth-url";

describe("authentication URL security", () => {
  it("allows plain HTTP cookies for localhost and loopback development URLs", () => {
    expect(isSecureAuthUrl("http://localhost:3001")).toBe(false);
    expect(isSecureAuthUrl("http://127.0.0.1:3001")).toBe(false);
  });

  it("requires secure cookie policy for HTTPS or unrecognized production URLs", () => {
    expect(isSecureAuthUrl("https://sales.medhavya.com")).toBe(true);
    expect(isSecureAuthUrl("")).toBe(true);
  });
});
