import { prisma } from "@/lib/prisma";

/** All discovery approvals are free only. A database error cannot enable external spend. */
export async function freeOnly(tenantId?: string | null) {
  if (!tenantId || tenantId === "platform") return false;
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
