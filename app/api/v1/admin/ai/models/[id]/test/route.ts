export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { normalizeScope } from "@/lib/ai/credentials";
import { runModelTest } from "@/lib/ai-testing";
import { checkSharedRateLimit } from "@/lib/rate-limit";

const testSchema = z.object({
  tenantId: z.string().optional().nullable(),
});

/**
 * Test a single AI model with a minimal real request at the given scope.
 * Used by the per-row "Test" action on the AI Models page. Primary and
 * fallback assignments are tested independently by the AI setup check.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ctx = await requireSuperAdmin();

    const rl = await checkSharedRateLimit(
      [`ai-model-test:${ctx.userId}:${params.id}`],
      6,
      60 * 1000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: { code: "RATE_LIMIT", message: "Too many model tests - wait a minute." } },
        { status: 429 }
      );
    }

    const model = await prisma.aIModel.findUnique({
      where: { id: params.id },
    });
    if (!model) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Model not found" } },
        { status: 404 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const data = testSchema.parse(body);
    const scope = normalizeScope(data.tenantId);

    const outcome = await runModelTest({ modelId: params.id, tenantId: scope });

    return NextResponse.json({
      ...outcome,
      modelId: model.id,
      displayName: model.displayName,
      checkedAt: new Date().toISOString(),
    });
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
