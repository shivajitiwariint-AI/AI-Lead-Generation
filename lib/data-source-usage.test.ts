import { describe, expect, it } from "vitest";
import {
  DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP,
  DATA_SOURCE_USAGE_DEFAULT_GLOBAL_CAP,
  resolveCompanyDailyCap,
  resolveGlobalDailyCap,
  utcDayKey,
} from "@/lib/data-source-usage";

describe("data source usage caps", () => {
  it("uses the UTC day key", () => {
    expect(utcDayKey(new Date("2026-12-13T23:59:59Z"))).toBe("2026-12-13");
    expect(utcDayKey(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14");
  });

  it("prefers the subscription plan value, then the env override, then the default", () => {
    expect(resolveCompanyDailyCap(250, {})).toBe(250);
    expect(resolveCompanyDailyCap(null, { DATA_SOURCE_DAILY_CALL_CAP: "40" })).toBe(40);
    expect(resolveCompanyDailyCap(null, {})).toBe(DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP);
    expect(resolveCompanyDailyCap(0, { DATA_SOURCE_DAILY_CALL_CAP: "nope" })).toBe(
      DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP
    );
    expect(resolveCompanyDailyCap(-5, {})).toBe(DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP);
  });

  it("resolves the platform-wide cap", () => {
    expect(resolveGlobalDailyCap({ DATA_SOURCE_GLOBAL_DAILY_CAP: "5000" })).toBe(5000);
    expect(resolveGlobalDailyCap({})).toBe(DATA_SOURCE_USAGE_DEFAULT_GLOBAL_CAP);
    expect(resolveGlobalDailyCap({ DATA_SOURCE_GLOBAL_DAILY_CAP: "-1" })).toBe(
      DATA_SOURCE_USAGE_DEFAULT_GLOBAL_CAP
    );
  });
});
