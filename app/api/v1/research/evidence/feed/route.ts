export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { SafeUrlError, fetchAuthorizedSource } from "@/lib/ai/safe-url";
import { FeedError, parseRequirementFeed } from "@/lib/ai/requirement-feed";

const feedSchema = z.object({
  url: z.string().trim().url().max(1000),
  authorized: z.literal(true),
});

/**
 * Retrieve an owner-authorized RSS/Atom/JSON requirement feed and list entries.
 * This never saves evidence, never follows entry links and never approves
 * anything - the user still selects and reviews each requirement.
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
    [`evidence-feed:tenant:${ctx.tenantId}`, `evidence-feed:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many feed imports - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const body = feedSchema.parse(await req.json());
    const source = await fetchAuthorizedSource({ url: body.url, authorized: true });
    const parsed = parseRequirementFeed(source.raw, source.contentType, source.finalUrl);
    if (!parsed.entries.length) {
      return NextResponse.json(
        {
          error: {
            code: "NO_ENTRIES",
            message:
              "The feed contained no public HTTPS requirement entries. Check the feed URL and entry links.",
          },
          warnings: source.warnings,
        },
        { status: 422 }
      );
    }
    return NextResponse.json({
      feed: {
        finalUrl: source.finalUrl,
        contentType: source.contentType,
        bytes: source.bytes,
        format: parsed.format,
        count: parsed.entries.length,
        skipped: parsed.skipped,
      },
      entries: parsed.entries.slice(0, 20),
      warnings: [
        ...source.warnings,
        "Feed entries are untrusted. Open the original source, review each fact and confirm authorization before importing.",
      ],
    });
  } catch (error) {
    if (error instanceof SafeUrlError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error instanceof FeedError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Enter an HTTPS feed URL and confirm authorization." } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "FEED_FAILED", message: "The requirement feed could not be read." } },
      { status: 500 }
    );
  }
}
