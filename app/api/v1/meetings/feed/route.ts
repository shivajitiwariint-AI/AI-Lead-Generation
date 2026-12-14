export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { calendarFeedSecret, calendarFeedUrl } from "@/lib/calendar-feed";

/**
 * The subscription URL for this tenant's meetings (Master Phase 12).
 * The token is derived from a server secret; the feed itself is read-only
 * ICS at /api/calendar/<token>. Fails closed when no secret is configured.
 */
export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;

  // Only owners/admins may read a workspace-wide feed link.
  if (!ctx.isSuperAdmin && !ctx.permissions.includes("team:manage") && !ctx.permissions.includes("settings:manage")) {
    return NextResponse.json(
      {
        error: {
          code: "FORBIDDEN",
          message: "Only workspace owners or admins can view the calendar feed link",
        },
      },
      { status: 403 }
    );
  }

  const secret = calendarFeedSecret();
  if (!secret) {
    return NextResponse.json(
      {
        error: {
          code: "NOT_CONFIGURED",
          message:
            "Calendar feed is not configured. Set CALENDAR_FEED_SECRET (or CRON_SECRET) in the environment.",
        },
      },
      { status: 503 }
    );
  }

  const baseUrl = process.env.APP_URL || req.nextUrl.origin;
  const feedUrl = calendarFeedUrl(baseUrl, ctx.tenantId, secret);
  return NextResponse.json({
    feedUrl,
    webcalUrl: feedUrl.replace(/^https?:/, "webcal:"),
    howTo: "Subscribe to this URL in Google Calendar or Outlook (Add calendar -> From URL). The token is a bearer secret: rotate the environment secret to revoke it.",
  });
}
