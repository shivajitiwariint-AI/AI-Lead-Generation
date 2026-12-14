export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { normalizeScope } from "@/lib/ai/credentials";
import { runProviderTest } from "@/lib/ai-testing";
import { checkSharedRateLimit } from "@/lib/rate-limit";

const testSchema = z.object({
  tenantId: z.string().optional().nullable(),
});

/**
 * Test one AI provider with a minimal real inference call at the given scope
 * (platform or a company). The result is classified and stored per scope;
 * no mock/fallback output is ever reported as success.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ctx = await requireSuperAdmin();

    const rl = await checkSharedRateLimit(
      [`ai-provider-test:${ctx.userId}:${params.id}`],
      6,
      60 * 1000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: { code: "RATE_LIMIT", message: "Too many provider tests - wait a minute." } },
        { status: 429 }
      );
    }

    const provider = await prisma.aIProvider.findUnique({
      where: { id: params.id },
    });
    if (!provider) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Provider not found" } },
        { status: 404 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const data = testSchema.parse(body);
    const scope = normalizeScope(data.tenantId);

    const outcome = await runProviderTest({ providerId: params.id, tenantId: scope });

    if (outcome.success) {
      await prisma.aIUsageLog.create({
        data: {
          tenantId: scope,
          providerId: provider.id,
          modelId: "",
          inputTokens: 0,
          outputTokens: 0,
          requestId: `test-${Date.now()}`,
        },
      });
    }

    return NextResponse.json(outcome);
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    if (error.message === "Forbidden: insufficient role") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Super admin access required" } },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    );
  }
}
