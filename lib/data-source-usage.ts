import { freeOnly } from "@/lib/ai/discovery-policy";
import { prisma } from "@/lib/prisma";
import { getTenantPlanLimits } from "@/lib/plan-limits";
import { logger } from "@/lib/logger";

/**
 * External data-source API consumption metering (Master additional
 * requirement, Task 4).
 *
 * Every provider call is counted twice with atomic upserts:
 *  - per company (`tenantId`) for attribution and the company cap, and
 *  - globally (`platform`) for the platform-wide cap on the shared key.
 * Increments are atomic, so concurrent requests cannot bypass the limits:
 * once the counter is over the cap, every further request is blocked.
 *
 * Caps: the company cap comes from the subscription plan (`dataSourceDaily`,
 * default 1000); the global cap from DATA_SOURCE_GLOBAL_DAILY_CAP (default
 * 10000). A metering failure fails closed (the provider is not called).
 */

export const DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP = 1000;
export const DATA_SOURCE_USAGE_DEFAULT_GLOBAL_CAP = 10000;
export const PLATFORM_SCOPE = "platform";

export function utcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function positiveInt(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function resolveCompanyDailyCap(
  planValue: number | null | undefined,
  env: Record<string, string | undefined> = process.env
): number {
  if (typeof planValue === "number" && planValue > 0) return planValue;
  return positiveInt(env.DATA_SOURCE_DAILY_CALL_CAP, DATA_SOURCE_USAGE_DEFAULT_DAILY_CAP);
}

export function resolveGlobalDailyCap(
  env: Record<string, string | undefined> = process.env
): number {
  return positiveInt(env.DATA_SOURCE_GLOBAL_DAILY_CAP, DATA_SOURCE_USAGE_DEFAULT_GLOBAL_CAP);
}

export type DataSourceUsageBlockReason = "company_daily_cap" | "platform_daily_cap" | null;

export interface DataSourceUsageDecision {
  allowed: boolean;
  reason: DataSourceUsageBlockReason;
  companyCalls: number;
  companyCap: number;
  globalCalls: number;
  globalCap: number;
}

async function increment(tenantId: string, providerKey: string, day: string, now: Date) {
  return prisma.dataSourceUsage.upsert({
    where: { tenantId_providerKey_day: { tenantId, providerKey, day } },
    create: { tenantId, providerKey, day, calls: 1, lastCallAt: now },
    update: { calls: { increment: 1 }, lastCallAt: now },
    select: { calls: true },
  });
}

export async function consumeDataSourceCall(params: {
  tenantId?: string | null;
  providerKey: string;
  now?: Date;
}): Promise<DataSourceUsageDecision> {
  const now = params.now ?? new Date();
  const day = utcDayKey(now);
  const providerKey = params.providerKey.slice(0, 50);
  const tenantId = params.tenantId?.trim() || PLATFORM_SCOPE;

  const companyCap =
    tenantId === PLATFORM_SCOPE
      ? resolveGlobalDailyCap()
      : resolveCompanyDailyCap((await getTenantPlanLimits(tenantId)).dataSourceDaily);
  const globalCap = resolveGlobalDailyCap();

  const company = await increment(tenantId, providerKey, day, now);
  const global =
    tenantId === PLATFORM_SCOPE
      ? company
      : await increment(PLATFORM_SCOPE, providerKey, day, now);

  const companyBlocked = company.calls > companyCap;
  const globalBlocked = global.calls > globalCap;
  const reason: DataSourceUsageBlockReason = companyBlocked
    ? "company_daily_cap"
    : globalBlocked
      ? "platform_daily_cap"
      : null;

  return {
    allowed: reason === null,
    reason,
    companyCalls: company.calls,
    companyCap,
    globalCalls: global.calls,
    globalCap,
  };
}

/**
 * Boolean gate for call sites. Fails closed when metering is unavailable so a
 * database problem can never turn into unlimited provider spend.
 */
export async function meteredDataSourceCall(
  tenantId: string | null | undefined,
  providerKey: string
): Promise<boolean> {
  try {
    if (await freeOnly(tenantId)) return false;
    const decision = await consumeDataSourceCall({ tenantId, providerKey });
    if (!decision.allowed) {
      logger.warn("data source call blocked by usage cap", {
        providerKey,
        tenantId: tenantId ?? PLATFORM_SCOPE,
        reason: decision.reason,
        companyCalls: decision.companyCalls,
        companyCap: decision.companyCap,
        globalCalls: decision.globalCalls,
        globalCap: decision.globalCap,
      });
    }
    return decision.allowed;
  } catch (err) {
    logger.error("data source usage metering failed - failing closed", {
      providerKey,
      tenantId: tenantId ?? PLATFORM_SCOPE,
      error: (err as Error).message,
    });
    return false;
  }
}

/** Today's usage for one company plus the effective caps (for UI/API). */
export async function getDataSourceUsage(tenantId: string, now: Date = new Date()) {
  const day = utcDayKey(now);
  const [limits, rows] = await Promise.all([
    getTenantPlanLimits(tenantId),
    prisma.dataSourceUsage.findMany({ where: { day }, orderBy: { calls: "desc" } }),
  ]);
  const companyCap = resolveCompanyDailyCap(limits.dataSourceDaily);
  const globalCap = resolveGlobalDailyCap();
  const own = rows.filter((r) => r.tenantId === tenantId);
  const global = rows.filter((r) => r.tenantId === PLATFORM_SCOPE);
  const providerKeys = Array.from(
    new Set([...own.map((r) => r.providerKey), ...global.map((r) => r.providerKey)])
  ).sort();
  return {
    day,
    companyCap,
    globalCap,
    providers: providerKeys.map((providerKey) => ({
      providerKey,
      companyCalls: own.find((r) => r.providerKey === providerKey)?.calls ?? 0,
      platformCalls: global.find((r) => r.providerKey === providerKey)?.calls ?? 0,
    })),
  };
}
