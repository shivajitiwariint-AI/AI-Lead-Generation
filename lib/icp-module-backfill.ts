/**
 * Dedicated ICP module backfill (Option 2).
 *
 * Before the dedicated `icps` module existed, ICP access came from the
 * `company` module. When a tenant has `company` (or has no module list at all,
 * which means the default set that includes `company`), it effectively had ICP
 * access. This planner preserves that access by adding `icps` - idempotent,
 * never removes anything, and never touches tenants that did not have it.
 */

export interface BackfillTenant {
  id: string;
  slug: string;
  enabledModules: unknown;
  /** True when an earlier backfill run already recorded this tenant. */
  previouslyBackfilled?: boolean;
}

export interface BackfillChange {
  tenantId: string;
  slug: string;
  before: string[];
  after: string[];
}

/** Audit action written after a tenant is backfilled (migration marker). */
export const ICP_BACKFILL_AUDIT_ACTION = "icp.module_backfilled";
/** Audit action the admin UI/operations should write when ICP is intentionally disabled. */
export const ICP_MODULE_DISABLED_AUDIT_ACTION = "icp.module_disabled";

export const DEFAULT_MODULES_WITH_COMPANY = ["leads", "company", "pipeline", "emails", "activity"];

function moduleList(value: unknown): string[] | null {
  return Array.isArray(value) ? value.map(String) : null;
}

/** True when the tenant currently has effective ICP access via `company`. */
export function hadEffectiveIcpAccess(enabledModules: unknown): boolean {
  const list = moduleList(enabledModules);
  if (list === null) {
    // null = unconfigured -> limited default set, which includes `company`.
    return DEFAULT_MODULES_WITH_COMPANY.includes("company");
  }
  return list.includes("company") || list.includes("icps") || list.includes("*");
}

/**
 * Whether this tenant should receive the backfill.
 *
 * A tenant that was already backfilled once and no longer has `icps` has had
 * it explicitly disabled afterwards - the migration must not silently turn it
 * back on.
 */
export function shouldBackfill(tenant: BackfillTenant): boolean {
  if (!hadEffectiveIcpAccess(tenant.enabledModules)) return false;
  const list = moduleList(tenant.enabledModules);
  if (list !== null && list.includes("icps")) return false;
  if (tenant.previouslyBackfilled) return false;
  return true;
}

/**
 * Plan the backfill. Tenants that already have `icps` are unchanged; tenants
 * that never had ICP access are left alone (the Super Admin can enable it).
 */
export function planIcpBackfill(tenants: BackfillTenant[]): BackfillChange[] {
  const changes: BackfillChange[] = [];
  for (const tenant of tenants) {
    if (!shouldBackfill(tenant)) continue;
    const list = moduleList(tenant.enabledModules);
    // null means "unconfigured" -> the limited default set applies. Writing an
    // explicit list must include those defaults, never replace them.
    const before = list ?? [...DEFAULT_MODULES_WITH_COMPANY];
    changes.push({
      tenantId: tenant.id,
      slug: tenant.slug,
      before: list ?? [],
      after: Array.from(new Set([...before, "icps"])),
    });
  }
  return changes;
}
