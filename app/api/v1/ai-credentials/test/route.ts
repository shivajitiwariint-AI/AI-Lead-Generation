export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { runProviderTest } from "@/lib/ai-testing";
import { checkSharedRateLimit } from "@/lib/rate-limit";

const testSchema = z.object({
  providerId: z.string().min(1),
});

/**
 * Company-scoped AI provider test (Master additional requirement).
 * Uses the effective credential for this workspace (company override,
 * inherited global key or environment) - the key is never asked for again.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai", permission: "integrations:read" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`ai-provider-test:tenant:${ctx.tenantId}`, `ai-provider-test:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many provider tests - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const data = testSchema.parse(await req.json());
    const provider = await prisma.aIProvider.findUnique({
      where: { id: data.providerId },
      select: { id: true },
    });
    if (!provider) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Provider not found" } },
        { status: 404 }
      );
    }
    const outcome = await runProviderTest({
      providerId: data.providerId,
      tenantId: ctx.tenantId,
    });
    return NextResponse.json({ data: outcome });
  } catch (error: any) {
    if (error?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(error?.message ?? "Test failed") } },
      { status: 500 }
    );
  }
}
