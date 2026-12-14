import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  authorizeResourceTenant,
  authorizeSuperAdmin,
  authorizeTenant,
  denyIfAiManual,
} from "@/lib/api-guard";
import type { AuthContext } from "@/lib/auth-helpers";
import {
  PlanLimitError,
  assertPlanCapacity,
  getTenantPlanLimits,
} from "@/lib/plan-limits";

/** Build a complete AuthContext stub for guard-matrix tests. */
function ctx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "user-1",
    userEmail: "owner@company.test",
    userStatus: "ACTIVE",
    tenantId: "tenant-a",
    tenantSlug: "company-a",
    tenantStatus: "ACTIVE",
    enabledModules: ["leads", "company", "pipeline", "emails", "activity"],
    operatingMode: "AI_WITH_APPROVAL",
    automationPaused: false,
    tenantAiEnabled: true,
    subscriptionStatus: "ACTIVE",
    subscriptionPeriodEnd: new Date(Date.now() + 30 * 86400000),
    subscriptionCancelAtPeriodEnd: false,
    subscriptionInternal: false,
    planSlug: "starter",
    planPriceMonthly: 1499,
    role: "COMPANY_OWNER",
    roleType: "Company Owner",
    permissions: ["leads:read", "leads:write", "messages:read", "messages:send"],
    isSuperAdmin: false,
    isAuthenticated: true,
    ...overrides,
  };
}

describe("authorizeTenant permission matrix", () => {
  it("allows an authenticated owner with the required module + permission", () => {
    expect(authorizeTenant(ctx(), { module: "leads", permission: "leads:write" })).toBeNull();
  });

  it("rejects unauthenticated requests with 401", () => {
    const denied = authorizeTenant(ctx({ isAuthenticated: false, userId: "" }));
    expect(denied?.status).toBe(401);
  });

  it("rejects inactive/suspended user accounts", () => {
    const denied = authorizeTenant(ctx({ userStatus: "SUSPENDED" }), { module: "leads" });
    expect(denied?.status).toBe(403);
  });

  it("rejects users with no workspace", () => {
    const denied = authorizeTenant(ctx({ tenantId: null }), { module: "leads" });
    expect(denied?.status).toBe(403);
  });

  it("rejects suspended or inactive companies", () => {
    for (const tenantStatus of ["SUSPENDED", "INACTIVE"]) {
      const denied = authorizeTenant(ctx({ tenantStatus }), { module: "leads" });
      expect(denied?.status).toBe(403);
    }
  });

  it("allows trial companies", () => {
    expect(authorizeTenant(ctx({ tenantStatus: "TRIAL" }), { module: "leads" })).toBeNull();
  });

  it("enforces module entitlement for new companies (limited starter set)", () => {
    // Default starter modules: leads, company, pipeline, emails, activity.
    const denied = authorizeTenant(ctx(), { module: "campaigns" });
    expect(denied?.status).toBe(403);
  });

  it("treats null enabledModules as the limited default set, never all modules", () => {
    const unconfigured = ctx({ enabledModules: null });
    expect(authorizeTenant(unconfigured, { module: "leads" })).toBeNull();
    expect(authorizeTenant(unconfigured, { module: "reports" })?.status).toBe(403);
  });

  it("blocks read-only analysts from writes (missing permission)", () => {
    const analyst = ctx({
      role: "READ_ONLY_ANALYST",
      permissions: ["leads:read", "reports:read"],
      enabledModules: ["leads", "reports"],
    });
    expect(authorizeTenant(analyst, { module: "leads", permission: "leads:read" })).toBeNull();
    expect(authorizeTenant(analyst, { module: "leads", permission: "leads:write" })?.status).toBe(403);
    expect(authorizeTenant(analyst, { module: "emails", permission: "messages:send" })?.status).toBe(403);
  });

  it("accepts any one of several permissions (OR semantics)", () => {
    const member = ctx({ permissions: ["settings:write"] });
    expect(
      authorizeTenant(member, { permission: ["users:write", "settings:write"] })
    ).toBeNull();
  });

  it("lets super admin bypass module/permission limits inside the platform workspace", () => {
    const admin = ctx({ isSuperAdmin: true, permissions: [], enabledModules: [] });
    expect(authorizeTenant(admin, { module: "campaigns", permission: "leads:delete" })).toBeNull();
  });
});

describe("authorizeSuperAdmin", () => {
  it("allows only super admins", () => {
    expect(authorizeSuperAdmin(ctx({ isSuperAdmin: true }))).toBeNull();
    expect(authorizeSuperAdmin(ctx())?.status).toBe(403);
    expect(authorizeSuperAdmin(ctx({ isAuthenticated: false }))?.status).toBe(401);
  });
});

describe("authorizeResourceTenant (cross-tenant isolation)", () => {
  it("denies resources owned by another company with 404 (no existence leak)", () => {
    const denied = authorizeResourceTenant(ctx(), "tenant-b");
    expect(denied?.status).toBe(404);
  });

  it("allows own-tenant resources and super admin platform access", () => {
    expect(authorizeResourceTenant(ctx(), "tenant-a")).toBeNull();
    expect(authorizeResourceTenant(ctx({ isSuperAdmin: true }), "tenant-b")).toBeNull();
  });

  it("denies missing ownership for company users", () => {
    expect(authorizeResourceTenant(ctx(), null)?.status).toBe(404);
    expect(authorizeResourceTenant(ctx(), undefined)?.status).toBe(404);
  });
});

describe("subscription gate (S3/S4)", () => {
  const expiredCtx = () =>
    ctx({
      subscriptionStatus: "EXPIRED",
      subscriptionPeriodEnd: new Date(Date.now() - 1000),
      planSlug: "starter",
      planPriceMonthly: 1499,
    });

  it("blocks writes for expired paid subscriptions", () => {
    const denied = authorizeTenant(expiredCtx(), { module: "leads", permission: "leads:write" });
    expect(denied?.status).toBe(403);
  });

  it("still allows reads for expired subscriptions (retention)", () => {
    expect(authorizeTenant(expiredCtx(), { module: "leads", permission: "leads:read" })).toBeNull();
  });

  it("never blocks free-plan subscriptions by time", () => {
    const freeExpired = ctx({
      subscriptionStatus: "ACTIVE",
      subscriptionPeriodEnd: new Date(Date.now() - 1000),
      planSlug: "free",
      planPriceMonthly: 0,
    });
    expect(authorizeTenant(freeExpired, { module: "leads", permission: "leads:write" })).toBeNull();
  });

  it("allows writes on active subscriptions and missing (legacy) ones", () => {
    expect(authorizeTenant(ctx(), { module: "leads", permission: "leads:write" })).toBeNull();
    expect(
      authorizeTenant(ctx({ subscriptionStatus: null }), { module: "leads", permission: "leads:write" })
    ).toBeNull();
  });
});

describe("AI operating-mode enforcement", () => {
  it("blocks AI actions in FULLY_MANUAL mode", () => {
    const denied = authorizeTenant(ctx({ operatingMode: "FULLY_MANUAL" }), {
      module: "leads",
      permission: "leads:write",
      aiAction: true,
    });
    expect(denied?.status).toBe(403);
  });

  it("blocks AI actions when the tenant AI switch is off", () => {
    expect(denyIfAiManual(ctx({ tenantAiEnabled: false }))?.status).toBe(403);
  });

  it("allows AI actions in approval and automated modes", () => {
    expect(denyIfAiManual(ctx({ operatingMode: "AI_WITH_APPROVAL" }))).toBeNull();
    expect(denyIfAiManual(ctx({ operatingMode: "FULLY_AI_AUTOMATED" }))).toBeNull();
  });

  it("only blocks paused automation when blockWhenPaused is set", () => {
    const paused = ctx({ automationPaused: true });
    expect(denyIfAiManual(paused)).toBeNull();
    expect(denyIfAiManual(paused, true)?.status).toBe(403);
  });

  it("non-AI routes are unaffected by manual mode", () => {
    expect(
      authorizeTenant(ctx({ operatingMode: "FULLY_MANUAL" }), {
        module: "leads",
        permission: "leads:write",
      })
    ).toBeNull();
  });
});

describe("plan limits", () => {
  function fakeClient({
    subscriptionPlanId = "plan-1" as string | null,
    tenantPlanId = "plan-1" as string | null,
    limits = { maxLeads: 2, maxUsers: 1, maxCampaigns: 1 } as Record<string, unknown>,
    counts = { leads: 2, users: 1, campaigns: 1 },
  } = {}) {
    return {
      subscription: { findFirst: async () => (subscriptionPlanId ? { planId: subscriptionPlanId } : null) },
      tenant: { findUnique: async () => (tenantPlanId ? { planId: tenantPlanId } : null) },
      plan: { findUnique: async () => ({ limits }) },
      lead: { count: async () => counts.leads },
      tenantUser: { count: async () => counts.users },
      campaign: { count: async () => counts.campaigns },
      // Locking count reads (SELECT id ... FOR UPDATE) return one row per record.
      $queryRaw: async (strings: TemplateStringsArray) => {
        const sql = strings.join("?");
        const n = /TenantUser/.test(sql)
          ? counts.users
          : /Campaign/.test(sql)
            ? counts.campaigns
            : counts.leads;
        return Array.from({ length: n }, (_, i) => ({ id: `row-${i}` }));
      },
    } as any;
  }

  it("reads limits from the effective plan", async () => {
    const limits = await getTenantPlanLimits("tenant-a", fakeClient());
    expect(limits).toEqual({
      maxLeads: 2,
      maxUsers: 1,
      maxCampaigns: 1,
      maxDocuments: null,
      maxWorkspaces: null,
      emailDaily: null,
      aiTokensMonthly: null,
      aiRequestsMonthly: null,
      dataSourceDaily: null,
    });
  });

  it("treats missing or negative limits as unlimited", async () => {
    const limits = await getTenantPlanLimits(
      "tenant-a",
      fakeClient({ limits: { maxLeads: -1 } })
    );
    expect(limits.maxLeads).toBeNull();
    expect(limits.maxUsers).toBeNull();
  });

  it("falls back to the tenant plan when no active subscription exists", async () => {
    const limits = await getTenantPlanLimits(
      "tenant-a",
      fakeClient({ subscriptionPlanId: null, tenantPlanId: "plan-1" })
    );
    expect(limits.maxLeads).toBe(2);
  });

  it("rejects new leads past maxLeads with a PLAN_LIMIT error", async () => {
    await expect(assertPlanCapacity(fakeClient(), "tenant-a", "maxLeads")).rejects.toBeInstanceOf(
      PlanLimitError
    );
    await assertPlanCapacity(
      fakeClient({ counts: { leads: 1, users: 0, campaigns: 0 } }),
      "tenant-a",
      "maxLeads"
    );
  });

  it("rejects new users past maxUsers and campaigns past maxCampaigns", async () => {
    await expect(assertPlanCapacity(fakeClient(), "tenant-a", "maxUsers")).rejects.toMatchObject({
      code: "PLAN_LIMIT",
      limitKey: "maxUsers",
      status: 403,
    });
    await expect(
      assertPlanCapacity(fakeClient(), "tenant-a", "maxCampaigns")
    ).rejects.toMatchObject({ code: "PLAN_LIMIT", limitKey: "maxCampaigns" });
  });

  it("allows everything when the plan has no limits", async () => {
    await assertPlanCapacity(fakeClient({ limits: {} }), "tenant-a", "maxLeads");
  });
});

describe("route authorization coverage", () => {
  // Intentionally public or secret-authenticated endpoints. Everything else
  // under app/api must reference an authorization mechanism.
  const allowlist = new Set([
    "app/api/auth/[...nextauth]/route.ts",
    "app/api/auth/register/route.ts",
    "app/api/auth/verify-email/route.ts",
    "app/api/health/route.ts",
    "app/api/ready/route.ts", // dependency readiness probe, no tenant data
    "app/api/v1/public/chat/route.ts",
    "app/api/v1/public/chat/[publicKey]/route.ts",
    "app/api/v1/public/chat/[publicKey]/widget.js/route.ts",
    "app/api/v1/workspaces/route.ts", // session-scoped to caller's own memberships
    "app/api/bounce/route.ts", // shared-secret webhook
    "app/api/cron/dispatch-due-jobs/route.ts", // CRON_SECRET authenticated
    "app/api/webhooks/meta/route.ts", // signed
    "app/api/webhooks/linkedin/route.ts", // signed
    "app/api/webhooks/resend/route.ts", // HMAC signed
    "app/api/webhooks/inbound-email/route.ts", // HMAC signed inbound replies
    "app/api/webhooks/whatsapp/route.ts", // Meta HMAC signed
    "app/api/calendar/[token]/route.ts", // signed calendar feed token
    "app/api/webhooks/payments/route.ts", // Razorpay/Stripe signature-verified
  ]);

  const guardPattern =
    /authorizeTenant|authorizeSuperAdmin|requireSuperAdmin|requirePermission|isSuperAdmin|canManage|assertTenantAccess/;

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else if (entry === "route.ts") out.push(full);
    }
    return out;
  }

  it("every non-public API route references an authorization guard", () => {
    const root = join(process.cwd(), "app", "api");
    expect(existsSync(root)).toBe(true);
    const unguarded: string[] = [];
    for (const file of walk(root)) {
      const rel = file.slice(process.cwd().length + 1).split("\\").join("/");
      if (allowlist.has(rel)) continue;
      const source = readFileSync(file, "utf8");
      if (!guardPattern.test(source)) unguarded.push(rel);
    }
    expect(unguarded).toEqual([]);
  });
});
