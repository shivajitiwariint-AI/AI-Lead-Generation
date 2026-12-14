export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { getDataSourceDefinition } from "@/lib/data-sources";
import { testDataSourceScope } from "@/lib/data-source-testing";
import { checkSharedRateLimit } from "@/lib/rate-limit";

/**
 * Test the data-source key this company actually uses (its own override or
 * the inherited global key). The probe never performs a billable search and
 * the result is stored on the credential that was tested.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { key: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, {
    module: "integrations",
    permission: "integrations:read",
  });
  if (denied) return denied;
  if (!getDataSourceDefinition(params.key)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Unknown data source" } },
      { status: 404 }
    );
  }

  const rl = await checkSharedRateLimit(
    [`data-source-test:tenant:${ctx.tenantId}`, `data-source-test:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many connection tests — wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const result = await testDataSourceScope({
      providerKey: params.key,
      scopeTenantId: ctx.tenantId,
      actorId: ctx.userId,
    });
    return NextResponse.json({ data: result, scope: ctx.tenantId });
  } catch (err: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Test failed") } },
      { status: 500 }
    );
  }
}
