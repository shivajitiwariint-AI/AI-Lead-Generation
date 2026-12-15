export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  CA_ATTRIBUTION,
  CA_OPEN_TENDERS_URL,
  CanadaBuysError,
  searchCanadaBuys,
} from "@/lib/canadabuys";

const bodySchema = z.object({
  keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(10),
  limit: z.number().int().min(1).max(50).optional(),
});

/**
 * Search CanadaBuys open tender notices (official open data CSV).
 * Organization-level fields only; personal contact columns in the source
 * file are never selected or returned. Nothing is stored.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;
  const rl = await checkSharedRateLimit(
    [`canadabuys:tenant:${ctx.tenantId}`, `canadabuys:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many CanadaBuys searches - wait a minute." } },
      { status: 429 }
    );
  }
  try {
    const body = bodySchema.parse(await req.json());
    const result = await searchCanadaBuys(body);
    return NextResponse.json(
      {
        ...result,
        source: {
          key: "canadabuys",
          name: "CanadaBuys open tender notices (open data CSV)",
          url: CA_OPEN_TENDERS_URL,
          access: "official_open_data",
          cost: "free",
          authorization: "none required (Open Government Licence - Canada)",
          attribution: CA_ATTRIBUTION,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof CanadaBuysError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Provide 1-10 approved keywords." } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "CA_FAILED", message: "The CanadaBuys search could not complete." } },
      { status: 500 }
    );
  }
}
