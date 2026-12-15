export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  FT_ATTRIBUTION,
  FT_SEARCH_URL,
  FindTenderError,
  searchFindTender,
} from "@/lib/find-tender";

const bodySchema = z.object({
  keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(10),
  limit: z.number().int().min(1).max(50).optional(),
  maxPages: z.number().int().min(1).max(5).optional(),
});

/**
 * Search UK Find a Tender active notices (official OCDS API 1.0, OGL).
 * Server-side stage filtering + bounded cursor pages; keyword filtering is
 * client-side over the scanned releases. Nothing is stored.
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
    [`find-tender:tenant:${ctx.tenantId}`, `find-tender:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many Find a Tender searches - wait a minute." } },
      { status: 429 }
    );
  }
  try {
    const body = bodySchema.parse(await req.json());
    const result = await searchFindTender(body);
    return NextResponse.json(
      {
        ...result,
        source: {
          key: "find_a_tender",
          name: "UK Find a Tender (OCDS API 1.0)",
          url: FT_SEARCH_URL,
          access: "official_open_data",
          cost: "free",
          authorization: "none required (OGL v3)",
          attribution: FT_ATTRIBUTION,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof FindTenderError) {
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
      { error: { code: "FT_FAILED", message: "The Find a Tender search could not complete." } },
      { status: 500 }
    );
  }
}
