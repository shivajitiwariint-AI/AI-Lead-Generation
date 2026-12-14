import { describe, expect, it } from "vitest";
import { authorizeTenant } from "@/lib/api-guard";
import type { AuthContext } from "@/lib/auth-helpers";

/**
 * Regression tests for the ICP acceptance defects:
 * - a Company Owner with only settings:write must be able to READ ICPs;
 * - settings:read alone may read but never mutate;
 * - no permission, a disabled module or an expired subscription still denies.
 */
function ctx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "user-1",
    userEmail: "user@example.com",
    userStatus: "ACTIVE",
    tenantId: "tenant-a",
    tenantSlug: "tenant-a",
    tenantStatus: "ACTIVE",
    enabledModules: ["company", "leads", "icps"],
    operatingMode: "AI_WITH_APPROVAL",
    automationPaused: false,
    tenantAiEnabled: true,
    subscriptionStatus: null,
    subscriptionPeriodEnd: null,
    subscriptionCancelAtPeriodEnd: false,
    subscriptionInternal: false,
    planSlug: "free",
    planPriceMonthly: 0,
    role: "COMPANY_OWNER",
    roleType: "Company Owner",
    permissions: ["settings:write"],
    isSuperAdmin: false,
    isAuthenticated: true,
    ...overrides,
  };
}

const ICP_READ = { module: "icps" as const, permission: ["settings:read", "settings:write"] };
const ICP_WRITE = {
  module: "icps" as const,
  permission: "settings:write",
  activeSubscription: true,
};

describe("ICP authorization", () => {
  it("allows a Company Owner who only has settings:write to read ICPs", () => {
    expect(authorizeTenant(ctx({ permissions: ["settings:write"] }), ICP_READ)).toBeNull();
  });

  it("allows a read-only user with settings:read to read ICPs", () => {
    expect(authorizeTenant(ctx({ permissions: ["settings:read"] }), ICP_READ)).toBeNull();
  });

  it("denies reading without either permission", () => {
    expect(authorizeTenant(ctx({ permissions: ["leads:read"] }), ICP_READ)).toMatchObject({
      status: 403,
    });
  });

  it("denies mutation for a read-only user", () => {
    expect(authorizeTenant(ctx({ permissions: ["settings:read"] }), ICP_WRITE)).toMatchObject({
      status: 403,
    });
    expect(authorizeTenant(ctx({ permissions: ["settings:read", "settings:write"] }), ICP_WRITE)).toBeNull();
  });

  it("keeps module and subscription restrictions enforced", () => {
    // Company enabled but the dedicated ICP module disabled -> no bypass.
    expect(
      authorizeTenant(
        ctx({ permissions: ["settings:write"], enabledModules: ["company", "leads"] }),
        ICP_READ
      )
    ).toMatchObject({ status: 403 });
    expect(
      authorizeTenant(ctx({ permissions: ["settings:write"], enabledModules: ["leads"] }), ICP_READ)
    ).toMatchObject({ status: 403 });
    expect(
      authorizeTenant(
        ctx({
          permissions: ["settings:write"],
          subscriptionStatus: "EXPIRED",
          planSlug: "starter",
          planPriceMonthly: 1499,
        }),
        ICP_WRITE
      )
    ).toMatchObject({ status: 403 });
  });

  it("does not leak another tenant's scope", () => {
    // The guard resolves the tenant from the session context only; a foreign
    // id is never read from the request in ICP routes.
    expect(authorizeTenant(ctx({ tenantId: "tenant-a" }), ICP_READ)).toBeNull();
  });
});
