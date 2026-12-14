import { describe, expect, it } from "vitest";
import {
  PILOT_DEFAULT_CATEGORIES,
  PILOT_DEFAULT_TARGETS,
  remainingCapacity,
  resolvePilotConfig,
} from "@/lib/pilot";

describe("resolvePilotConfig", () => {
  const on = { PILOT_ENABLED: "true" };
  const off = { PILOT_ENABLED: "false" };
  const pilotProfile = (pilot: Record<string, unknown>) => ({
    targetMarket: { pilot },
  });

  it("stays disabled unless tenant flag AND env switch are both on", () => {
    expect(resolvePilotConfig(pilotProfile({ enabled: true }), off).enabled).toBe(false);
    expect(resolvePilotConfig(pilotProfile({ enabled: false }), on).enabled).toBe(false);
    expect(resolvePilotConfig(pilotProfile({ enabled: true }), on).enabled).toBe(true);
    expect(resolvePilotConfig(null, on).enabled).toBe(false);
    expect(resolvePilotConfig(undefined, on).enabled).toBe(false);
  });

  it("defaults to dry-run (owner must explicitly opt out)", () => {
    expect(resolvePilotConfig(pilotProfile({}), on).dryRun).toBe(true);
    expect(resolvePilotConfig(pilotProfile({ dryRun: false }), on).dryRun).toBe(false);
    expect(resolvePilotConfig(pilotProfile({ dryRun: true }), on).dryRun).toBe(true);
  });

  it("uses pilot default categories and targets", () => {
    const cfg = resolvePilotConfig(pilotProfile({ enabled: true }), on);
    expect(cfg.categories).toEqual(PILOT_DEFAULT_CATEGORIES);
    expect(cfg.dailyTargets).toEqual(PILOT_DEFAULT_TARGETS);
  });

  it("honours customized categories/targets and ignores junk", () => {
    const cfg = resolvePilotConfig(
      pilotProfile({
        enabled: true,
        categories: ["Document AI", 42, ""],
        dailyTargets: { prospects: 50, qualified: "x", drafts: 0 },
      }),
      on
    );
    expect(cfg.categories).toEqual(["Document AI"]);
    expect(cfg.dailyTargets.prospects).toBe(50);
    expect(cfg.dailyTargets.qualified).toBe(PILOT_DEFAULT_TARGETS.qualified);
    expect(cfg.dailyTargets.drafts).toBe(PILOT_DEFAULT_TARGETS.drafts);
  });
});

describe("remainingCapacity", () => {
  it("never goes negative", () => {
    expect(remainingCapacity(30, 12)).toBe(18);
    expect(remainingCapacity(30, 30)).toBe(0);
    expect(remainingCapacity(30, 45)).toBe(0);
    expect(remainingCapacity(10, 0)).toBe(10);
  });
});
