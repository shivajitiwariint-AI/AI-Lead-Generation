export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { getDataSourceDefinition } from "@/lib/data-sources";
import { testDataSourceScope } from "@/lib/data-source-testing";
import { checkSharedRateLimit } from "@/lib/rate-limit";

/**
 * Test a data-source credential at the global scope or for one company.
 * Runs the smallest authorized provider request (never a billable search)
 * and stores the sanitized result on the credential that was tested.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { key: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  if (!ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Super admin access required" } },
      { status: 403 }
    );
  }
  if (!getDataSourceDefinition(params.key)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Unknown data source" } },
      { status: 404 }
    );
  }

  const rl = await checkSharedRateLimit(
    [`data-source-test:platform:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many connection tests — wait a minute." } },
      { status: 429 }
    );
  }

  const requested = req.nextUrl.searchParams.get("tenantId")?.trim();
  let scope = "platform";
  if (requested && requested !== "platform") {
    const tenant = await prisma.tenant.findUnique({
      where: { id: requested },
      select: { id: true },
    });
    if (!tenant) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Unknown company for this key scope" } },
        { status: 400 }
      );
    }
    scope = tenant.id;
  }

  try {
    const result = await testDataSourceScope({
      providerKey: params.key,
      scopeTenantId: scope,
      actorId: ctx.userId,
    });
    return NextResponse.json({ data: result, scope });
  } catch (err: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Test failed") } },
      { status: 500 }
    );
  }
}
