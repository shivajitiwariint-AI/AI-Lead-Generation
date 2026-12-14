import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { subscriptionWriteBlocked } from "@/lib/subscription-policy";
import { withDbRetry } from "@/lib/db-retry";

/**
 * Plan-limit enforcement (Phase 2).
 *
 * Limits live on `Plan.limits` as JSON: `{ maxLeads, maxUsers, maxCampaigns }`.
 * A missing/null/negative value means unlimited.
 *
 * Counts are taken inside a MySQL named lock scoped to the tenant so two
 * concurrent creates cannot both pass the last remaining slot. The lock is
 * released even when the callback throws.
 */

export type PlanLimitKey =
  | "maxLeads"
  | "maxUsers"
  | "maxCampaigns"
  | "maxDocuments"
  | "maxWorkspaces";

export interface PlanLimits {
  /** Per-workspace storage count of Lead rows. */
  maxLeads: number | null;
  /** Per-workspace active memberships. */
  maxUsers: number | null;
  /** Per-workspace count. */
  maxCampaigns: number | null;
  /** Per-workspace knowledge documents (count). */
  maxDocuments: number | null;
  /** Per-user owned workspaces (enforced at registration, not per-tenant). */
  maxWorkspaces: number | null;
  /** Per-workspace sends per day (null = env/pilot cap governs). */
  emailDaily: number | null;
  /** Monthly AI token budget from plan (null = AIBudget system governs). */
  aiTokensMonthly: number | null;
  /** Monthly AI request budget from plan (null = not enforced by plan). */
  aiRequestsMonthly: number | null;
  /** External data-source API calls per workspace per day (null = env default). */
  dataSourceDaily: number | null;
}

export const LIMIT_KEYS = [
  "maxLeads",
  "maxUsers",
  "maxCampaigns",
  "maxDocuments",
  "maxWorkspaces",
  "emailDaily",
  "aiTokensMonthly",
  "aiRequestsMonthly",
  "dataSourceDaily",
] as const;

function emptyLimits(): PlanLimits {
  return {
    maxLeads: null,
    maxUsers: null,
    maxCampaigns: null,
    maxDocuments: null,
    maxWorkspaces: null,
    emailDaily: null,
    aiTokensMonthly: null,
    aiRequestsMonthly: null,
    dataSourceDaily: null,
  };
}

export class PlanLimitError extends Error {
  code = "PLAN_LIMIT";
  constructor(
    public limitKey: PlanLimitKey,
    public limit: number,
    message: string,
    public status = 403
  ) {
    super(message);
  }
}

function normalizeLimit(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < 0) return null; // -1 / negative = unlimited
  return Math.floor(n);
}

function parseLimits(raw: unknown): PlanLimits {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    maxLeads: normalizeLimit(value.maxLeads),
    maxUsers: normalizeLimit(value.maxUsers),
    maxCampaigns: normalizeLimit(value.maxCampaigns),
    maxDocuments: normalizeLimit(value.maxDocuments),
    maxWorkspaces: normalizeLimit(value.maxWorkspaces),
    emailDaily: normalizeLimit(value.emailDaily),
    aiTokensMonthly: normalizeLimit(value.aiTokensMonthly),
    aiRequestsMonthly: normalizeLimit(value.aiRequestsMonthly),
    dataSourceDaily: normalizeLimit(value.dataSourceDaily),
  };
}

/** Merge subscription entitlement overrides (limit keys only) over plan limits. */
function applyOverrides(planLimitsRaw: unknown, override: unknown): PlanLimits {
  const base = (planLimitsRaw && typeof planLimitsRaw === "object" ? planLimitsRaw : {}) as Record<string, unknown>;
  const over = (override && typeof override === "object" ? override : {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...base };
  for (const key of LIMIT_KEYS) {
    if (key in over) merged[key] = over[key];
  }
  return parseLimits(merged);
}

export async function getPlanLimitsBySlug(
  slug: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<PlanLimits> {
  const plan = await client.plan.findUnique({ where: { slug }, select: { limits: true } });
  return parseLimits(plan?.limits);
}

/** Effective plan: the paid/trialing subscription wins, else the tenant's plan. */
export async function getTenantPlanLimits(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<PlanLimits> {
  const now = new Date();
  const subscription = await client.subscription.findFirst({
    where: {
      tenantId,
      status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
      currentPeriodEnd: { gt: now },
    },
    orderBy: { currentPeriodEnd: "desc" },
    select: { planId: true, entitlementsOverride: true },
  });

  const tenant = await client.tenant.findUnique({
    where: { id: tenantId },
    select: { planId: true },
  });

  const planId = subscription?.planId ?? tenant?.planId ?? null;
  if (!planId) return emptyLimits();

  const plan = await client.plan.findUnique({
    where: { id: planId },
    select: { limits: true },
  });
  return applyOverrides(plan?.limits, subscription?.entitlementsOverride);
}

/**
 * Subscription gate for AI execution that happens outside API routes
 * (background jobs, cron, local worker requests). Mirrors `lib/api-guard.ts`:
 * suspended/inactive companies and expired/cancelled/suspended subscriptions
 * may not run AI. A missing subscription is not blocked (legacy tenants are
 * backfilled to Free).
 */
export async function tenantAiAccessBlocked(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<boolean> {
  const tenant = await client.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, planId: true },
  });
  if (!tenant) return true;
  if (tenant.status !== "ACTIVE" && tenant.status !== "TRIAL") return true;

  const subscription = await client.subscription.findFirst({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    select: {
      status: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
      entitlementsOverride: true,
      planId: true,
    },
  });
  const planId = subscription?.planId ?? tenant.planId;
  const plan = planId
    ? await client.plan.findUnique({
        where: { id: planId },
        select: { slug: true, priceMonthly: true },
      })
    : null;
  return subscriptionWriteBlocked(subscription, plan);
}

export async function getTenantUsage(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
) {
  const [leads, users, campaigns, documents] = await Promise.all([
    client.lead.count({ where: { tenantId } }),
    client.tenantUser.count({ where: { tenantId, status: "ACTIVE" } }),
    client.campaign.count({ where: { tenantId } }),
    client.knowledgeDocument.count({ where: { tenantId } }),
  ]);
  return { maxLeads: leads, maxUsers: users, maxCampaigns: campaigns, maxDocuments: documents };
}

/**
 * Run `fn` while holding a per-tenant MySQL advisory lock. Any create that
 * enforces a count limit should use this so the check and insert are atomic.
 */
export async function withTenantCapacityLock<T>(
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return withDbRetry(() => prisma.$transaction(
    async (tx) => {
      // Verified on TiDB: MySQL GET_LOCK does not reliably provide mutual
      // exclusion inside Prisma interactive transactions (two connections can
      // both acquire it), while a pessimistic row lock on the tenant row does.
      // The lock is held for the transaction and released automatically.
      await tx.$queryRaw`SELECT id FROM Tenant WHERE id = ${tenantId} FOR UPDATE`;
      return await fn(tx);
    },
    { timeout: 20000 }
  ));
}

function limitMessage(key: PlanLimitKey, limit: number): string {
  switch (key) {
    case "maxLeads":
      return `Your plan allows up to ${limit} leads. Upgrade your plan to add more.`;
    case "maxUsers":
      return `Your plan allows up to ${limit} team members. Upgrade your plan to invite more.`;
    case "maxCampaigns":
      return `Your plan allows up to ${limit} campaigns. Upgrade your plan to create more.`;
    case "maxDocuments":
      return `Your plan allows up to ${limit} knowledge documents. Upgrade your plan to add more.`;
    case "maxWorkspaces":
      return `Your plan allows up to ${limit} workspace(s). Upgrade your plan to create more.`;
  }
}

/**
 * Assert that one more record fits the plan. Must run inside
 * `withTenantCapacityLock` so the count is stable.
 */
export async function assertPlanCapacity(
  tx: Prisma.TransactionClient,
  tenantId: string,
  key: PlanLimitKey,
  additional = 1
): Promise<void> {
  const limits = await getTenantPlanLimits(tenantId, tx);
  const limit = limits[key];
  if (limit === null) return;

  if (key === "maxWorkspaces") {
    throw new Error("maxWorkspaces is per-user; use assertWorkspaceCapacity instead");
  }

  const current =
    key === "maxLeads"
      ? // Locking reads see the latest committed rows; plain counts inside a
        // REPEATABLE READ transaction would use a stale snapshot and let
        // concurrent requests all pass the last slot (verified on TiDB).
        (await tx.$queryRaw`SELECT id FROM \`Lead\` WHERE tenantId = ${tenantId} FOR UPDATE` as unknown[]).length
      : key === "maxUsers"
        ? (await tx.$queryRaw`SELECT id FROM TenantUser WHERE tenantId = ${tenantId} AND status = 'ACTIVE' FOR UPDATE` as unknown[]).length
        : key === "maxDocuments"
          ? (await tx.$queryRaw`SELECT id FROM KnowledgeDocument WHERE tenantId = ${tenantId} FOR UPDATE` as unknown[]).length
          : (await tx.$queryRaw`SELECT id FROM Campaign WHERE tenantId = ${tenantId} FOR UPDATE` as unknown[]).length;

  if (current + additional > limit) {
    throw new PlanLimitError(key, limit, limitMessage(key, limit));
  }
}

/**
 * Workspace creation restriction (S3): a user may own at most
 * `maxWorkspaces` workspaces under the Free plan (registration always
 * lands on Free). Counted via COMPANY_OWNER memberships.
 */
export async function assertWorkspaceCapacity(
  userId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<void> {
  const limits = await getPlanLimitsBySlug("free", client);
  const limit = limits.maxWorkspaces;
  if (limit === null) return;
  const memberships = await client.tenantUser.findMany({
    where: { userId },
    select: { roleId: true },
  });
  if (!memberships.length) return;
  const ownerRoles = await client.role.findMany({
    where: { id: { in: memberships.map((m) => m.roleId) }, type: "COMPANY_OWNER" },
    select: { id: true },
  });
  const ownerRoleIds = new Set(ownerRoles.map((r) => r.id));
  const owned = memberships.filter((m) => ownerRoleIds.has(m.roleId)).length;
  if (owned + 1 > limit) {
    throw new PlanLimitError("maxWorkspaces", limit, limitMessage("maxWorkspaces", limit));
  }
}

/** Remaining lead slots, or null when unlimited. */
export async function remainingLeadCapacity(tenantId: string): Promise<number | null> {
  const limits = await getTenantPlanLimits(tenantId);
  if (limits.maxLeads === null) return null;
  const used = await prisma.lead.count({ where: { tenantId } });
  return Math.max(0, limits.maxLeads - used);
}
