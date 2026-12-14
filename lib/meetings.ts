/**
 * Meeting and calendar helpers (Master Phase 12).
 *
 * Pure functions are unit-tested: timezone conversion, ICS generation
 * (RFC 5545 basics) and calendar deep links. No external calendar API is
 * called; ICS export/feed is the interoperable path that works without OAuth
 * credentials. Feed token signing lives in `lib/calendar-feed.ts` (server).
 */

export const MEETING_STATUSES = ["proposed", "scheduled", "completed", "canceled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

const TRANSITIONS: Record<MeetingStatus, MeetingStatus[]> = {
  proposed: ["scheduled", "canceled"],
  scheduled: ["scheduled", "completed", "canceled"],
  completed: [],
  canceled: [],
};

export function isKnownMeetingStatus(value: string): value is MeetingStatus {
  return (MEETING_STATUSES as readonly string[]).includes(value);
}

export function validateMeetingTransition(
  from: string,
  to: string
): { allowed: boolean; reason?: string } {
  if (!isKnownMeetingStatus(to)) return { allowed: false, reason: `Unknown meeting status: ${to}` };
  if (from === to) return { allowed: true };
  if (!isKnownMeetingStatus(from)) return { allowed: true };
  if (TRANSITIONS[from].includes(to)) return { allowed: true };
  if (from === "completed") return { allowed: false, reason: "A completed meeting is final." };
  if (from === "canceled") return { allowed: false, reason: "A canceled meeting is final." };
  return { allowed: false, reason: `Cannot move a meeting from ${from} to ${to}.` };
}

export const MIN_MEETING_MINUTES = 5;
export const MAX_MEETING_MINUTES = 8 * 60;

/** Validate an absolute meeting window. Returns an error string or null. */
export function validateMeetingWindow(params: {
  startsAt: Date;
  endsAt: Date;
  now?: Date;
  requireFuture?: boolean;
}): string | null {
  const { startsAt, endsAt } = params;
  const now = params.now ?? new Date();
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return "Start and end must be valid dates.";
  }
  if (endsAt.getTime() <= startsAt.getTime()) return "The meeting must end after it starts.";
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (minutes < MIN_MEETING_MINUTES) return `A meeting must last at least ${MIN_MEETING_MINUTES} minutes.`;
  if (minutes > MAX_MEETING_MINUTES) return `A meeting cannot last more than ${MAX_MEETING_MINUTES / 60} hours.`;
  // 5 minutes of clock skew tolerated when scheduling.
  if (params.requireFuture && startsAt.getTime() < now.getTime() - 5 * 60 * 1000) {
    return "The meeting start must be in the future.";
  }
  return null;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function resolveTimezone(timezone: string | null | undefined, fallback = "UTC"): string {
  return timezone && isValidTimezone(timezone) ? timezone : fallback;
}

export function formatInTimezone(
  date: Date,
  timezone: string,
  options: Intl.DateTimeFormatOptions = {}
): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: resolveTimezone(timezone),
    ...options,
  }).format(date);
}

/** Offset (ms) of a timezone at a given instant: local wall-clock minus UTC. */
function timezoneOffsetMs(instant: Date, timezone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(
    parts.year,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour === 24 ? 0 : (parts.hour ?? 0),
    parts.minute ?? 0,
    parts.second ?? 0
  );
  return asUtc - instant.getTime();
}

/**
 * Convert a wall-clock string (e.g. from `<input type="datetime-local">`,
 * `YYYY-MM-DDTHH:mm`) in a specific IANA timezone to the UTC instant.
 * Two passes handle DST boundaries.
 */
export function zonedTimeToUtc(local: string, timezone: string): Date {
  const tz = resolveTimezone(timezone);
  const match = local
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) {
    const parsed = new Date(local);
    if (Number.isNaN(parsed.getTime())) throw new Error("Invalid date-time");
    return parsed;
  }
  const [, y, mo, d, h, mi, s] = match;
  const naive = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  let ts = naive - timezoneOffsetMs(new Date(naive), tz);
  ts = naive - timezoneOffsetMs(new Date(ts), tz);
  return new Date(ts);
}

/** `YYYY-MM-DDTHH:mm` in the given timezone (for form defaults). */
export function utcToZonedInput(date: Date, timezone: string): string {
  const tz = resolveTimezone(timezone);
  const offset = timezoneOffsetMs(date, tz);
  const shifted = new Date(date.getTime() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate()
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

// ---------------------------------------------------------------
// ICS (RFC 5545)
// ---------------------------------------------------------------

/** Escape text per RFC 5545 (backslash, semicolon, comma, newline). */
export function escapeIcsText(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

function utf8Length(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code <= 0x7f) return 1;
  if (code <= 0x7ff) return 2;
  if (code <= 0xffff) return 3;
  return 4;
}

/** Fold content lines at 75 octets (continuation lines start with a space). */
export function foldIcsLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  const limit = 75;
  for (const char of line) {
    const size = utf8Length(char);
    if (bytes + size > limit) {
      out.push(current);
      current = ` ${char}`;
      bytes = 1 + size;
    } else {
      current += char;
      bytes += size;
    }
  }
  out.push(current);
  return out.join("\r\n");
}

export function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
    date.getUTCDate()
  )}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

export interface IcsMeeting {
  id: string;
  title: string;
  startsAt: Date | string;
  endsAt: Date | string;
  status: string;
  notes?: string | null;
  location?: string | null;
  meetingUrl?: string | null;
  cancelReason?: string | null;
}

export interface IcsLead {
  name: string;
  company?: string | null;
  email?: string | null;
}

function meetingStatusLine(status: string): string {
  if (status === "canceled") return "STATUS:CANCELLED";
  if (status === "proposed") return "STATUS:TENTATIVE";
  if (status === "completed") return "STATUS:CONFIRMED";
  return "STATUS:CONFIRMED";
}

function eventLines(params: {
  meeting: IcsMeeting;
  lead?: IcsLead | null;
  organizerName: string;
  organizerEmail?: string | null;
  baseUrl: string;
  now: Date;
}): string[] {
  const { meeting, lead, organizerName, organizerEmail, baseUrl, now } = params;
  const starts = new Date(meeting.startsAt);
  const ends = new Date(meeting.endsAt);
  const details = [
    lead ? `Lead: ${lead.name}${lead.company ? ` (${lead.company})` : ""}` : null,
    meeting.meetingUrl ? `Meeting link: ${meeting.meetingUrl}` : null,
    meeting.notes ? `Notes: ${meeting.notes}` : null,
    meeting.cancelReason ? `Canceled: ${meeting.cancelReason}` : null,
    `Open in app: ${baseUrl.replace(/\/$/, "")}/meetings`,
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VEVENT",
    `UID:${meeting.id}@ai-lead-generation`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(starts)}`,
    `DTEND:${formatIcsUtc(ends)}`,
    `SUMMARY:${escapeIcsText(meeting.title)}`,
    `DESCRIPTION:${escapeIcsText(details)}`,
    meetingStatusLine(meeting.status),
    "SEQUENCE:0",
  ];
  if (meeting.location) lines.push(`LOCATION:${escapeIcsText(meeting.location)}`);
  if (meeting.meetingUrl) lines.push(`URL:${meeting.meetingUrl}`);
  if (organizerEmail) {
    lines.push(`ORGANIZER;CN=${escapeIcsText(organizerName)}:mailto:${organizerEmail}`);
  } else {
    lines.push(`ORGANIZER;CN=${escapeIcsText(organizerName)}:mailto:noreply@ai-lead-generation.local`);
  }
  if (lead?.email) {
    lines.push(
      `ATTENDEE;CN=${escapeIcsText(lead.name)};ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${lead.email}`
    );
  }
  lines.push("END:VEVENT");
  return lines;
}

function wrapCalendar(name: string, lines: string[]): string {
  const all = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AI Lead Generation//Meetings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    ...lines,
    "END:VCALENDAR",
  ];
  return `${all.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function buildMeetingIcs(params: {
  meeting: IcsMeeting;
  lead?: IcsLead | null;
  organizerName: string;
  organizerEmail?: string | null;
  baseUrl: string;
  now?: Date;
}): string {
  return wrapCalendar(
    params.meeting.title,
    eventLines({ ...params, now: params.now ?? new Date() })
  );
}

export function buildTenantFeedIcs(params: {
  tenantName: string;
  meetings: IcsMeeting[];
  leadsById?: Map<string, IcsLead>;
  leadIdByMeetingId?: Map<string, string>;
  organizerName: string;
  organizerEmail?: string | null;
  baseUrl: string;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const events = params.meetings.flatMap((meeting) => {
    const leadId = params.leadIdByMeetingId?.get(meeting.id);
    return eventLines({
      meeting,
      lead: leadId ? params.leadsById?.get(leadId) ?? null : null,
      organizerName: params.organizerName,
      organizerEmail: params.organizerEmail,
      baseUrl: params.baseUrl,
      now,
    });
  });
  return wrapCalendar(params.tenantName, events);
}

// ---------------------------------------------------------------
// Calendar deep links (no credentials required)
// ---------------------------------------------------------------

export function googleCalendarUrl(params: {
  meeting: IcsMeeting;
  lead?: IcsLead | null;
  baseUrl: string;
}): string {
  const { meeting, lead } = params;
  const starts = new Date(meeting.startsAt);
  const ends = new Date(meeting.endsAt);
  const details = [
    lead ? `Lead: ${lead.name}${lead.company ? ` (${lead.company})` : ""}` : null,
    meeting.notes || null,
    meeting.meetingUrl || null,
    `${params.baseUrl.replace(/\/$/, "")}/meetings`,
  ]
    .filter(Boolean)
    .join("\n");
  const query = new URLSearchParams({
    action: "TEMPLATE",
    text: meeting.title,
    dates: `${formatIcsUtc(starts)}/${formatIcsUtc(ends)}`,
    details,
    ...(meeting.location ? { location: meeting.location } : {}),
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

export function outlookCalendarUrl(params: {
  meeting: IcsMeeting;
  lead?: IcsLead | null;
  baseUrl: string;
}): string {
  const { meeting, lead } = params;
  const starts = new Date(meeting.startsAt);
  const ends = new Date(meeting.endsAt);
  const body = [
    lead ? `Lead: ${lead.name}${lead.company ? ` (${lead.company})` : ""}` : null,
    meeting.notes || null,
    meeting.meetingUrl || null,
    `${params.baseUrl.replace(/\/$/, "")}/meetings`,
  ]
    .filter(Boolean)
    .join("\n");
  const query = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: meeting.title,
    startdt: starts.toISOString(),
    enddt: ends.toISOString(),
    body,
    ...(meeting.location ? { location: meeting.location } : {}),
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${query.toString()}`;
}

// ---------------------------------------------------------------
// (Feed token signing lives in lib/calendar-feed.ts - server only.)
// ---------------------------------------------------------------

