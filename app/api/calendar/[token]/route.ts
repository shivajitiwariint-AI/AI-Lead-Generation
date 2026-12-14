export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { buildTenantFeedIcs } from "@/lib/meetings";
import { calendarFeedSecret, verifyCalendarFeedToken } from "@/lib/calendar-feed";

/**
 * Public, token-authenticated ICS feed (Master Phase 12).
 *
 * `GET /api/calendar/<tenantId>.<hmac>` returns the tenant's proposed and
 * scheduled meetings as a calendar subscription. The token is a bearer
 * secret: it is unguessable, tenant-scoped and compared in constant time.
 * No cookie/session is needed so Google Calendar / Outlook can fetch it.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { token: string } }
) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkSharedRateLimit([`calendar:ip:${ip}`], 120, 60 * 1000);
  if (!rl.allowed) {
    return new NextResponse("Too many requests", { status: 429 });
  }

  const secret = calendarFeedSecret();
  if (!secret) {
    return new NextResponse("Calendar feed is not configured", { status: 503 });
  }

  const token = decodeURIComponent(params.token ?? "");
  const check = verifyCalendarFeedToken(token, secret);
  if (!check.valid || !check.tenantId) {
    // Deliberately identical for malformed and wrong tokens.
    return new NextResponse("Not found", { status: 404 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: check.tenantId },
    select: { id: true, name: true, status: true },
  });
  if (!tenant || tenant.status !== "ACTIVE") {
    return new NextResponse("Not found", { status: 404 });
  }

  const meetings = await prisma.meeting.findMany({
    where: {
      tenantId: tenant.id,
      status: { in: ["proposed", "scheduled", "completed"] },
    },
    orderBy: { startsAt: "asc" },
    take: 500,
  });

  const leadIds = Array.from(new Set(meetings.map((m) => m.leadId)));
  const leads = leadIds.length
    ? await prisma.lead.findMany({
        where: { id: { in: leadIds }, tenantId: tenant.id },
        select: { id: true, name: true, company: true, email: true },
      })
    : [];
  const leadsById = new Map(leads.map((l) => [l.id, l]));
  const leadIdByMeetingId = new Map(meetings.map((m) => [m.id, m.leadId]));

  const ics = buildTenantFeedIcs({
    tenantName: `${tenant.name} meetings`,
    meetings: meetings.map((m) => ({
      id: m.id,
      title: m.title,
      startsAt: m.startsAt,
      endsAt: m.endsAt,
      status: m.status,
      notes: m.notes,
      location: m.location,
      meetingUrl: m.meetingUrl,
      cancelReason: m.cancelReason,
    })),
    leadsById,
    leadIdByMeetingId,
    organizerName: tenant.name,
    baseUrl: process.env.APP_URL || req.nextUrl.origin,
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="meetings.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
