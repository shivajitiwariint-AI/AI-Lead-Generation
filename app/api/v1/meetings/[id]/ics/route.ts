export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { buildMeetingIcs } from "@/lib/meetings";

/** Download one meeting as an ICS calendar event (Master Phase 12). */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:read" });
  if (denied) return denied;

  const meeting = await prisma.meeting.findFirst({
    where: { id: params.id, tenantId: ctx.tenantId },
  });
  if (!meeting) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Meeting not found" } },
      { status: 404 }
    );
  }

  const [lead, tenant, organizer] = await Promise.all([
    prisma.lead.findFirst({
      where: { id: meeting.leadId, tenantId: ctx.tenantId },
      select: { name: true, company: true, email: true },
    }),
    prisma.tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true } }),
    ctx.userId
      ? prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true, email: true } })
      : Promise.resolve(null),
  ]);

  const ics = buildMeetingIcs({
    meeting: {
      id: meeting.id,
      title: meeting.title,
      startsAt: meeting.startsAt,
      endsAt: meeting.endsAt,
      status: meeting.status,
      notes: meeting.notes,
      location: meeting.location,
      meetingUrl: meeting.meetingUrl,
      cancelReason: meeting.cancelReason,
    },
    lead,
    organizerName: organizer?.name ?? tenant?.name ?? "Sales team",
    organizerEmail: organizer?.email ?? null,
    baseUrl: process.env.APP_URL || req.nextUrl.origin,
  });

  const filename = `meeting-${meeting.id.slice(0, 8)}.ics`;
  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
