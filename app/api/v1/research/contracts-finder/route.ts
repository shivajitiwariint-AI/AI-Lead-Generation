export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  CF_ATTRIBUTION,
  CF_SEARCH_URL,
  ContractsFinderError,
  searchContractsFinder,
} from "@/lib/contracts-finder";

const bodySchema = z.object({
  keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(10),
  limit: z.number().int().min(1).max(50).optional(),
  maxPages: z.number().int().min(1).max(5).optional(),
});

/**
 * Search UK Contracts Finder active notices (official open data, OGL).
 * The endpoint has no server-side keyword filter (verified live), so the
 * connector scans bounded recent pages and filters client-side. Nothing is
 * stored; notice documents are never fetched.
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
    [`contracts-finder:tenant:${ctx.tenantId}`, `contracts-finder:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many Contracts Finder searches - wait a minute." } },
      { status: 429 }
    );
  }
  try {
    const body = bodySchema.parse(await req.json());
    const result = await searchContractsFinder(body);
    return NextResponse.json(
      {
        ...result,
        source: {
          key: "contracts_finder",
          name: "UK Contracts Finder (OCDS open data)",
          url: CF_SEARCH_URL,
          access: "official_open_data",
          cost: "free",
          authorization: "none required (OGL open data)",
          attribution: CF_ATTRIBUTION,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof ContractsFinderError) {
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
      { error: { code: "CF_FAILED", message: "The Contracts Finder search could not complete." } },
      { status: 500 }
    );
  }
}
