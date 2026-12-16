import { prisma } from "@/lib/prisma";

/**
 * Tenants explicitly authorized by the owner for external free-tier AI
 * (comma-separated tenant ids in the deployment environment). Empty by
 * default, so the free-only policy below applies unchanged everywhere else.
 * This is a tenant allowlist, not a provider choice - the AI Gateway still
 * resolves the provider from the existing assignments.
 */
function externalAiAuthorized(tenantId: string): boolean {
  return (process.env.EXTERNAL_AI_AUTHORIZED_TENANTS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .includes(tenantId);
}

/** All discovery approvals are free only. A database error cannot enable external spend. */
export async function freeOnly(tenantId?: string | null) {
  if (!tenantId || tenantId === "platform") return false;
  if (externalAiAuthorized(tenantId)) return false;
  try {
    return Boolean(
      await prisma.researchSource.findFirst({
        where: { tenantId, approved: true, sourceType: "discovery_profile" },
        select: { id: true },
      }),
    );
  } catch {
    return true;
  }
}
export const costBlock = "Free only policy blocks unverified external costs.";
