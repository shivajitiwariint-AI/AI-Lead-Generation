import { cache } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isInternalExempt } from "@/lib/subscription-policy";

export type UserRole =
  | "SUPER_ADMIN"
  | "COMPANY_OWNER"
  | "COMPANY_ADMIN"
  | "SALES_MANAGER"
  | "SALES_REPRESENTATIVE"
  | "READ_ONLY_ANALYST";

export interface AuthContext {
  userId: string;
  userEmail: string;
  userStatus: string;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantStatus: string | null;
  enabledModules: string[] | null;
  operatingMode: string | null;
  automationPaused: boolean;
  tenantAiEnabled: boolean;
  subscriptionStatus: string | null;
  subscriptionPeriodEnd: Date | null;
  subscriptionCancelAtPeriodEnd: boolean;
  subscriptionInternal: boolean;
  planSlug: string | null;
  planPriceMonthly: number | null;
  role: UserRole | null;
  roleType: string | null;
  permissions: string[];
  isSuperAdmin: boolean;
  isAuthenticated: boolean;
}

/**
 * Resolve the signed-in user, their active workspace and permissions.
 *
 * Memoized with React `cache()` so the layout and the page share a single
 * execution per request instead of hitting the database twice.
 */
export const getAuthContext = cache(async (): Promise<AuthContext> => {
  const session = await getServerSession(authOptions);

  if (!session?.user) {
    return {
      userId: "",
      userEmail: "",
      userStatus: "",
      tenantId: null,
      tenantSlug: null,
      tenantStatus: null,
      enabledModules: null,
      operatingMode: null,
      automationPaused: false,
      tenantAiEnabled: true,
      subscriptionStatus: null,
      subscriptionPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false,
      subscriptionInternal: false,
      planSlug: null,
      planPriceMonthly: null,
      role: null,
      roleType: null,
      permissions: [],
      isSuperAdmin: false,
      isAuthenticated: false,
    };
  }

  const userId = (session.user as any).id as string;
  const userEmail = session.user.email as string;
  const sessionTenantId = ((session.user as any).tenantId as string | null) ?? null;

  // Find the user's tenant memberships
  const tenantUsers = await prisma.tenantUser.findMany({
    where: { userId, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
  });

  if (tenantUsers.length === 0) {
    return {
      userId,
      userEmail,
      userStatus: (session.user as any).status as string,
      tenantId: null,
      tenantSlug: null,
      tenantStatus: null,
      enabledModules: null,
      operatingMode: null,
      automationPaused: false,
      tenantAiEnabled: true,
      subscriptionStatus: null,
      subscriptionPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false,
      subscriptionInternal: false,
      planSlug: null,
      planPriceMonthly: null,
      role: null,
      roleType: null,
      permissions: [],
      isSuperAdmin: false,
      isAuthenticated: true,
    };
  }

  // Honour the workspace the user picked (stored on the JWT) when they still
  // belong to it, otherwise fall back to their oldest membership.
  const membership =
    (sessionTenantId && tenantUsers.find((m) => m.tenantId === sessionTenantId)) ||
    tenantUsers[0];

  // These lookups are independent — run them in parallel.
  const [tenant, role, rolePermissions, subscription] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: membership.tenantId } }),
    prisma.role.findUnique({ where: { id: membership.roleId } }),
    prisma.rolePermission.findMany({ where: { roleId: membership.roleId } }),
    prisma.subscription.findFirst({
      where: { tenantId: membership.tenantId },
      orderBy: { createdAt: "desc" },
      select: {
        status: true,
        currentPeriodEnd: true,
        cancelAtPeriodEnd: true,
        entitlementsOverride: true,
        planId: true,
      },
    }),
  ]);
  const effectivePlanId = subscription?.planId ?? tenant?.planId ?? null;
  const plan = effectivePlanId
    ? await prisma.plan.findUnique({
        where: { id: effectivePlanId },
        select: { slug: true, priceMonthly: true },
      })
    : null;

  const permissionIds = rolePermissions.map((rp) => rp.permissionId);
  const permissions =
    permissionIds.length > 0
      ? await prisma.permission.findMany({
          where: { id: { in: permissionIds } },
          select: { key: true },
        })
      : [];

  const roleType = (role?.type as UserRole) ?? null;

  return {
    userId,
    userEmail,
    userStatus: (session.user as any).status as string,
    tenantId: membership.tenantId,
    tenantSlug: tenant?.slug ?? null,
    tenantStatus: tenant?.status ?? null,
    enabledModules: (tenant?.enabledModules as string[] | null) ?? null,
    operatingMode: tenant?.operatingMode ?? null,
    automationPaused: tenant?.automationPaused ?? false,
    tenantAiEnabled: tenant?.aiEnabled !== false,
    subscriptionStatus: subscription?.status ?? null,
    subscriptionPeriodEnd: subscription?.currentPeriodEnd ?? null,
    subscriptionCancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    subscriptionInternal: isInternalExempt(subscription),
    planSlug: plan?.slug ?? null,
    planPriceMonthly: plan?.priceMonthly ?? null,
    role: roleType,
    roleType: role?.name ?? null,
    permissions: permissions.map((p) => p.key),
    isSuperAdmin: roleType === "SUPER_ADMIN",
    isAuthenticated: true,
  };
});

export async function getCurrentTenantId(): Promise<string | null> {
  const ctx = await getAuthContext();
  return ctx.tenantId;
}

export async function requireAuth() {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    throw new Error("Unauthenticated");
  }
  return ctx;
}

export async function requireTenant() {
  const ctx = await requireAuth();
  if (!ctx.tenantId) {
    throw new Error("No tenant context");
  }
  return ctx;
}

export async function requirePermission(permissionKey: string) {
  const ctx = await requireAuth();
  if (!ctx.permissions.includes(permissionKey) && !ctx.isSuperAdmin) {
    throw new Error(`Forbidden: missing permission "${permissionKey}"`);
  }
  return ctx;
}

export async function requireRole(allowedRoles: UserRole[]) {
  const ctx = await requireAuth();
  if (!ctx.role || !allowedRoles.includes(ctx.role)) {
    throw new Error("Forbidden: insufficient role");
  }
  return ctx;
}

export async function requireSuperAdmin() {
  return requireRole(["SUPER_ADMIN"]);
}

export async function assertTenantAccess(tenantId: string) {
  const ctx = await requireAuth();
  if (!ctx.isSuperAdmin && ctx.tenantId !== tenantId) {
    throw new Error("Forbidden: cross-tenant access denied");
  }
  return ctx;
}

export async function getUserPermissions(userId: string): Promise<string[]> {
  const tenantUsers = await prisma.tenantUser.findMany({
    where: { userId },
  });

  const permissionIds = new Set<string>();
  for (const tu of tenantUsers) {
    const rps = await prisma.rolePermission.findMany({
      where: { roleId: tu.roleId },
      select: { permissionId: true },
    });
    for (const rp of rps) {
      permissionIds.add(rp.permissionId);
    }
  }

  if (permissionIds.size === 0) return [];

  const perms = await prisma.permission.findMany({
    where: { id: { in: Array.from(permissionIds) } },
    select: { key: true },
  });
  return perms.map((p) => p.key);
}
