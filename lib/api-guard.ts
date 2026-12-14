import { NextResponse } from "next/server";
import type { AuthContext } from "@/lib/auth-helpers";
import { isModuleAllowedForTenant } from "@/lib/module-access";
import { subscriptionWriteBlocked } from "@/lib/subscription-policy";

/**
 * Centralized authorization for API route handlers.
 *
 * Routes still resolve the auth context with `getAuthContext()` (so existing
 * behaviour is preserved), then call `authorizeTenant()` / `authorizeSuperAdmin()`
 * and return the response when access is denied.
 *
 * This keeps a single source of truth for:
 *   - authenticated + active user
 *   - active/trial company (suspended and inactive companies are cut off)
 *   - module entitlement (new companies only get the starter module set)
 *   - permission keys (read-only analysts cannot mutate or send)
 *   - platform scope for Super Admin operations
 */

export type GuardPermission = string | string[];

export interface TenantGuardOptions {
  /** Module key from the company's enabledModules allowlist. */
  module?: string;
  /** Required permission key(s). The user needs at least one. */
  permission?: GuardPermission;
  /** Also allow Super Admin even without the tenant permission. */
  allowSuperAdmin?: boolean;
  /** Require a tenant workspace (default true). */
  requireTenant?: boolean;
  /**
   * When true, block AI entry points when the company is in FULLY_MANUAL
   * mode or its tenant AI switch is off. automationPaused is enforced by
   * the orchestrator for autonomous runs and checked separately there.
   */
  aiAction?: boolean;
  /** When true, also block when automation is paused (autonomous workflow runs). */
  blockWhenPaused?: boolean;
  /**
   * When true (mutation/AI routes), block writes while the company's
   * subscription is expired/cancelled/suspended per lifecycle policy.
   * Reads stay available so existing data remains accessible.
   */
  activeSubscription?: boolean;
}

function deny(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status });
}

function hasAnyPermission(ctx: AuthContext, permission?: GuardPermission): boolean {
  if (!permission) return true;
  const required = Array.isArray(permission) ? permission : [permission];
  return required.some((key) => ctx.permissions.includes(key));
}

/**
 * Validate a signed-in user against their active company.
 * Returns a ready-to-return NextResponse when denied, otherwise null.
 */
export function authorizeTenant(
  ctx: AuthContext,
  options: TenantGuardOptions = {}
): NextResponse | null {
  if (!ctx.isAuthenticated) {
    return deny("UNAUTHENTICATED", "Sign in required", 401);
  }

  if (ctx.userStatus && ctx.userStatus !== "ACTIVE") {
    return deny("FORBIDDEN", "This user account is not active", 403);
  }

  const requireTenant = options.requireTenant !== false;
  if (requireTenant && !ctx.tenantId) {
    return deny("FORBIDDEN", "No active workspace for this account", 403);
  }

  // Super Admin operates from the platform workspace and is not limited by a
  // customer company's module set or role permissions. Customer-facing routes
  // still require a real tenant, which the check above enforces.
  if (ctx.isSuperAdmin) return null;

  if (ctx.tenantStatus && ctx.tenantStatus !== "ACTIVE" && ctx.tenantStatus !== "TRIAL") {
    return deny("FORBIDDEN", "This company is suspended or inactive", 403);
  }

  if (options.module && !isModuleAllowedForTenant(ctx.enabledModules, options.module)) {
    return deny(
      "MODULE_DISABLED",
      "This module is not enabled for your company. Ask your administrator to enable it.",
      403
    );
  }

  if (options.permission && !hasAnyPermission(ctx, options.permission)) {
    const label = Array.isArray(options.permission)
      ? options.permission.join(" or ")
      : options.permission;
    return deny("FORBIDDEN", `Missing permission: ${label}`, 403);
  }

  if (options.aiAction) {
    const aiDenied = denyIfAiManual(ctx, options.blockWhenPaused);
    if (aiDenied) return aiDenied;
  }

  // Subscription gate: explicit via activeSubscription, or automatic for
  // write-type permissions (reads always stay available for retention).
  const permissionKeys = options.permission
    ? Array.isArray(options.permission)
      ? options.permission
      : [options.permission]
    : [];
  const isWritePermission = permissionKeys.some((k) =>
    /:(write|send|approve|delete)$/.test(k)
  );
  const subscriptionGateApplies =
    options.activeSubscription === true ||
    (options.activeSubscription !== false && isWritePermission);

  if (subscriptionGateApplies && ctx.subscriptionStatus) {
    const blocked = subscriptionWriteBlocked(
      {
        status: ctx.subscriptionStatus,
        currentPeriodEnd: ctx.subscriptionPeriodEnd,
        cancelAtPeriodEnd: ctx.subscriptionCancelAtPeriodEnd,
        entitlementsOverride: ctx.subscriptionInternal ? { internal: true } : null,
      },
      { slug: ctx.planSlug, priceMonthly: ctx.planPriceMonthly }
    );
    if (blocked) {
      return deny(
        "SUBSCRIPTION_INACTIVE",
        "Your subscription is inactive or expired. Renew or upgrade to continue — your existing data remains available read-only.",
        403
      );
    }
  }

  return null;
}

/**
 * AI operating-mode / kill-switch guard for explicit AI entry points.
 * Returns a ready-to-return response when AI work must not run.
 */
export function denyIfAiManual(ctx: AuthContext, blockWhenPaused = false): NextResponse | null {
  if (ctx.isSuperAdmin) return null;
  if (ctx.tenantAiEnabled === false) {
    return deny("AI_DISABLED", "AI is turned off for this company. Ask your administrator to enable it.", 403);
  }
  if (ctx.operatingMode === "FULLY_MANUAL") {
    return deny(
      "AI_MANUAL_MODE",
      "AI automation is off — this company is in Manual mode. Switch the AI mode to approval or automated to use AI actions.",
      403
    );
  }
  if (blockWhenPaused && ctx.automationPaused) {
    return deny("AUTOMATION_PAUSED", "Automation is paused for this company. Resume automation to run the AI workflow.", 403);
  }
  return null;
}

/** Super Admin-only guard for platform administration endpoints. */
export function authorizeSuperAdmin(ctx: AuthContext): NextResponse | null {
  if (!ctx.isAuthenticated) {
    return deny("UNAUTHENTICATED", "Sign in required", 401);
  }
  if (!ctx.isSuperAdmin) {
    return deny("FORBIDDEN", "Super admin access required", 403);
  }
  return null;
}

/**
 * Resource-level ownership guard. Use after fetching a record by id to make
 * sure it belongs to the caller's workspace before mutating it.
 */
export function authorizeResourceTenant(
  ctx: AuthContext,
  resourceTenantId: string | null | undefined
): NextResponse | null {
  if (!ctx.isSuperAdmin && (!resourceTenantId || resourceTenantId !== ctx.tenantId)) {
    return deny("NOT_FOUND", "Resource not found", 404);
  }
  return null;
}

/**
 * AI operating-mode enforcement. Returns true when AI work is allowed for the
 * company. FULLY_MANUAL disables autonomous and single-lead AI actions.
 */
export function isAiOperatingModeAllowed(mode: string | null | undefined): boolean {
  return mode !== "FULLY_MANUAL";
}
