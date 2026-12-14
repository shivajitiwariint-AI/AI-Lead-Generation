import { describe, expect, it } from "vitest";
import { hadEffectiveIcpAccess, planIcpBackfill } from "@/lib/icp-module-backfill";
import { isModuleAllowedForTenant } from "@/lib/module-access";

describe("dedicated ICP module backfill", () => {
  it("preserves effective access for tenants that had it through company", () => {
    const changes = planIcpBackfill([
      { id: "1", slug: "has-company", enabledModules: ["leads", "company"] },
      { id: "2", slug: "already-icp", enabledModules: ["company", "icps"] },
      { id: "3", slug: "unconfigured", enabledModules: null },
      { id: "4", slug: "no-company", enabledModules: ["leads"] },
      { id: "5", slug: "wildcard", enabledModules: ["*"] },
    ]);
    const bySlug = Object.fromEntries(changes.map((change) => [change.slug, change]));
    expect(bySlug["has-company"].after).toEqual(["leads", "company", "icps"]);
    expect(bySlug["unconfigured"].after).toEqual([
      "leads",
      "company",
      "pipeline",
      "emails",
      "activity",
      "icps",
    ]);
    expect(bySlug["wildcard"].after).toEqual(["*", "icps"]);
    // Already enabled or never authorized: untouched.
    expect(bySlug["already-icp"]).toBeUndefined();
    expect(bySlug["no-company"]).toBeUndefined();
  });

  it("is idempotent", () => {
    const first = planIcpBackfill([{ id: "1", slug: "a", enabledModules: ["company"] }]);
    const alreadyApplied = planIcpBackfill([{ id: "1", slug: "a", enabledModules: first[0].after }]);
    expect(alreadyApplied).toHaveLength(0);
  });

  it("never re-enables ICP for a tenant that was backfilled and then explicitly disabled", () => {
    const changes = planIcpBackfill([
      { id: "1", slug: "explicitly-disabled", enabledModules: ["company", "leads"], previouslyBackfilled: true },
      { id: "2", slug: "never-migrated", enabledModules: ["company", "leads"], previouslyBackfilled: false },
    ]);
    expect(changes.map((change) => change.slug)).toEqual(["never-migrated"]);
  });

  it("distinguishes company-based access from no access", () => {
    expect(hadEffectiveIcpAccess(["company"])).toBe(true);
    expect(hadEffectiveIcpAccess(null)).toBe(true);
    expect(hadEffectiveIcpAccess(["leads", "emails"])).toBe(false);
    expect(hadEffectiveIcpAccess([])).toBe(false);
  });
});

describe("dedicated ICP module enforcement", () => {
  it("is authoritative: company enabled does NOT grant ICP access", () => {
    expect(isModuleAllowedForTenant(["company"], "icps")).toBe(false);
    expect(isModuleAllowedForTenant(["company", "icps"], "icps")).toBe(true);
    expect(isModuleAllowedForTenant(["*"], "icps")).toBe(true);
    expect(isModuleAllowedForTenant(null, "icps")).toBe(false);
  });
});
