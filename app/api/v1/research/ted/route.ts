export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { TED_ATTRIBUTION, TED_SEARCH_URL, TedError, searchTedNotices } from "@/lib/ted";

const bodySchema = z.object({
  keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(10),
  cpvCodes: z.array(z.string().regex(/^\d{2,8}$/)).max(10).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  page: z.number().int().min(1).max(50).optional(),
  limit: z.number().int().min(1).max(25).optional(),
  activeOnly: z.boolean().optional(),
});

/**
 * Search official EU TED procurement notices through the documented, openly
 * accessible Search API. Read-only: nothing is stored and no notice document
 * or entry link is fetched.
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
    [`ted-search:tenant:${ctx.tenantId}`, `ted-search:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many TED searches - wait a minute." } },
      { status: 429 }
    );
  }
  try {
    const body = bodySchema.parse(await req.json());
    const result = await searchTedNotices(body);
    return NextResponse.json(
      {
        ...result,
        source: {
          key: "ted",
          name: "TED - EU procurement notices",
          url: TED_SEARCH_URL,
          access: "official_open_api",
          cost: "free",
          authorization: "none required (open API)",
          attribution: TED_ATTRIBUTION,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof TedError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Provide 1-10 approved keywords and optional CPV codes or dates.",
          },
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "TED_FAILED", message: "The TED search could not complete." } },
      { status: 500 }
    );
  }
}
