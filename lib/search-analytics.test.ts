import { describe, expect, it } from "vitest";
import { buildSearchAnalytics, providerSourceOf } from "@/lib/search-analytics";

const run = (overrides: Record<string, unknown> = {}) => ({
  status: "completed",
  createdAt: "2026-12-14T00:00:00.000Z",
  discoveryType: "potential_businesses",
  foundCount: 0,
  createdCount: 0,
  criteria: {},
  ...overrides,
});

describe("providerSourceOf", () => {
  it("extracts the source name without inventing one", () => {
    expect(providerSourceOf("Google Maps: HTTP 403")).toBe("Google Maps");
    expect(providerSourceOf("fetch failed")).toBe("fetch failed");
    expect(providerSourceOf("")).toBe("unknown");
    expect(providerSourceOf("x".repeat(200)).length).toBeLessThanOrEqual(60);
  });
});

describe("buildSearchAnalytics", () => {
  it("returns empty analytics (not fabricated zeros) for no runs", () => {
    const result = buildSearchAnalytics([]);
    expect(result.total).toBe(0);
    expect(result.acceptanceRate).toBeNull();
    expect(result.duplicateRate).toBeNull();
    expect(result.lastRunAt).toBeNull();
  });

  it("counts statuses, candidates and accepted leads from stored diagnostics", () => {
    const result = buildSearchAnalytics([
      run({
        status: "partial_success",
        foundCount: 10,
        createdCount: 2,
        criteria: {
          diagnostics: {
            duplicates: 3,
            rejected: 5,
            qualified: 2,
            createdCount: 2,
            completedSources: ["Google Maps"],
            errors: ["Google Maps: HTTP 403"],
            billing: "unknown",
          },
        },
      }),
      run({
        status: "no_matches",
        criteria: { diagnostics: { completedSources: ["Google Maps"], billing: "unknown" } },
      }),
      run({
        status: "failed",
        criteria: { diagnostics: { errors: ["Apollo: HTTP 401", "Google Maps: quota"] } },
      }),
      run({ status: "running" }),
    ]);

    expect(result.total).toBe(4);
    expect(result.partial).toBe(1);
    expect(result.noMatches).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.stillRunning).toBe(1);
    expect(result.candidates).toBe(10);
    expect(result.duplicates).toBe(3);
    expect(result.rejected).toBe(5);
    expect(result.qualified).toBe(2);
    expect(result.accepted).toBe(2);
    expect(result.acceptanceRate).toBe(20);
    expect(result.duplicateRate).toBe(30);
    expect(result.providerErrors).toEqual([
      { source: "Google Maps", count: 2 },
      { source: "Apollo", count: 1 },
    ]);
    expect(result.completedSources).toEqual([{ source: "Google Maps", count: 2 }]);
    expect(result.billing).toEqual({ confirmed: 0, unknown: 4 });
    expect(result.lastRunAt).toBe("2026-12-14T00:00:00.000Z");
  });

  it("groups runs by discovery type and never divides by zero", () => {
    const result = buildSearchAnalytics([
      run({ discoveryType: "potential_businesses", createdCount: 1, foundCount: 1 }),
      run({ discoveryType: "explicit_requirements", createdCount: 0, foundCount: 0 }),
    ]);
    expect(result.byDiscoveryType).toEqual([
      { type: "explicit_requirements", runs: 1, accepted: 0 },
      { type: "potential_businesses", runs: 1, accepted: 1 },
    ]);
    expect(result.acceptanceRate).toBe(100);
  });
});
