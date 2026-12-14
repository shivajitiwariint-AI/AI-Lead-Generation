import { describe, expect, it } from "vitest";
import {
  buildMeetingIcs,
  buildTenantFeedIcs,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtc,
  googleCalendarUrl,
  isValidTimezone,
  outlookCalendarUrl,
  utcToZonedInput,
  validateMeetingTransition,
  validateMeetingWindow,
  zonedTimeToUtc,
} from "@/lib/meetings";
import {
  calendarFeedSecret,
  calendarFeedUrl,
  signCalendarFeedToken,
  verifyCalendarFeedToken,
} from "@/lib/calendar-feed";

const baseMeeting = {
  id: "11111111-2222-3333-4444-555555555555",
  title: "Discovery call, pricing; Q&A",
  startsAt: "2026-12-15T10:00:00.000Z",
  endsAt: "2026-12-15T10:30:00.000Z",
  status: "scheduled",
  notes: "Discuss\nrequirements",
  location: "Google Meet",
  meetingUrl: "https://meet.example.com/abc",
};

describe("meeting window validation", () => {
  const now = new Date("2026-12-13T00:00:00.000Z");

  it("accepts a normal future window", () => {
    expect(
      validateMeetingWindow({
        startsAt: new Date("2026-12-15T10:00:00Z"),
        endsAt: new Date("2026-12-15T10:30:00Z"),
        now,
        requireFuture: true,
      })
    ).toBeNull();
  });

  it("rejects inverted, too short, too long and past windows", () => {
    expect(
      validateMeetingWindow({
        startsAt: new Date("2026-12-15T10:30:00Z"),
        endsAt: new Date("2026-12-15T10:00:00Z"),
        now,
      })
    ).toMatch(/end after/);
    expect(
      validateMeetingWindow({
        startsAt: new Date("2026-12-15T10:00:00Z"),
        endsAt: new Date("2026-12-15T10:02:00Z"),
        now,
      })
    ).toMatch(/at least/);
    expect(
      validateMeetingWindow({
        startsAt: new Date("2026-12-15T10:00:00Z"),
        endsAt: new Date("2026-12-15T19:00:00Z"),
        now,
      })
    ).toMatch(/more than/);
    expect(
      validateMeetingWindow({
        startsAt: new Date("2026-12-12T10:00:00Z"),
        endsAt: new Date("2026-12-12T10:30:00Z"),
        now,
        requireFuture: true,
      })
    ).toMatch(/future/);
  });
});

describe("meeting transitions", () => {
  it("allows the lifecycle and blocks reopening", () => {
    expect(validateMeetingTransition("proposed", "scheduled").allowed).toBe(true);
    expect(validateMeetingTransition("scheduled", "completed").allowed).toBe(true);
    expect(validateMeetingTransition("scheduled", "canceled").allowed).toBe(true);
    expect(validateMeetingTransition("completed", "scheduled").allowed).toBe(false);
    expect(validateMeetingTransition("canceled", "scheduled").allowed).toBe(false);
    expect(validateMeetingTransition("proposed", "completed").allowed).toBe(false);
    expect(validateMeetingTransition("scheduled", "scheduled").allowed).toBe(true);
  });
});

describe("timezones", () => {
  it("validates IANA zones", () => {
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("America/New_York")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
  });

  it("converts zoned wall-clock input to UTC", () => {
    expect(zonedTimeToUtc("2026-12-15T10:00", "UTC").toISOString()).toBe(
      "2026-12-15T10:00:00.000Z"
    );
    expect(zonedTimeToUtc("2026-12-15T10:00", "Asia/Kolkata").toISOString()).toBe(
      "2026-12-15T04:30:00.000Z"
    );
    // January is EST (UTC-5) in New York.
    expect(zonedTimeToUtc("2026-01-15T09:00", "America/New_York").toISOString()).toBe(
      "2026-01-15T14:00:00.000Z"
    );
  });

  it("round-trips UTC instants back to a zoned form value", () => {
    const instant = new Date("2026-12-15T04:30:00.000Z");
    expect(utcToZonedInput(instant, "Asia/Kolkata")).toBe("2026-12-15T10:00");
    expect(utcToZonedInput(instant, "UTC")).toBe("2026-12-15T04:30");
  });
});

describe("ICS generation", () => {
  it("escapes text and folds long lines at 75 octets", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const folded = foldIcsLine(`DESCRIPTION:${"x".repeat(200)}`);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(lines.slice(1).every((line) => line.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(`DESCRIPTION:${"x".repeat(200)}`);
  });

  it("formats UTC stamps", () => {
    expect(formatIcsUtc(new Date("2026-12-15T04:30:05Z"))).toBe("20261215T043005Z");
  });

  it("builds a valid single-event calendar with CRLF", () => {
    const ics = buildMeetingIcs({
      meeting: baseMeeting,
      lead: { name: "Asha Rao", company: "Acme", email: "asha@acme.example" },
      organizerName: "Medhavya Sales",
      organizerEmail: "sales@medhavya.example",
      baseUrl: "https://app.example.com",
      now: new Date("2026-12-13T00:00:00Z"),
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART:20261215T100000Z");
    expect(ics).toContain("DTEND:20261215T103000Z");
    expect(ics).toContain("SUMMARY:Discovery call\\, pricing\\; Q&A");
    expect(ics).toContain("ATTENDEE;CN=Asha Rao");
    expect(ics).toContain("ORGANIZER;CN=Medhavya Sales");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).not.toContain("\n\n");
  });

  it("marks canceled and proposed meetings honestly", () => {
    const canceled = buildMeetingIcs({
      meeting: { ...baseMeeting, status: "canceled", cancelReason: "Client rescheduled" },
      organizerName: "Sales",
      baseUrl: "https://app.example.com",
    });
    expect(canceled).toContain("STATUS:CANCELLED");
    expect(canceled).toContain("Canceled: Client rescheduled");

    const proposed = buildMeetingIcs({
      meeting: { ...baseMeeting, status: "proposed" },
      organizerName: "Sales",
      baseUrl: "https://app.example.com",
    });
    expect(proposed).toContain("STATUS:TENTATIVE");
  });

  it("builds a multi-event tenant feed", () => {
    const feed = buildTenantFeedIcs({
      tenantName: "Medhavya",
      meetings: [
        baseMeeting,
        { ...baseMeeting, id: "m2", title: "Proposal review", status: "proposed" },
      ],
      leadIdByMeetingId: new Map([
        [baseMeeting.id, "lead-1"],
        ["m2", "lead-2"],
      ]),
      leadsById: new Map([
        ["lead-1", { name: "Asha", email: "asha@acme.example" }],
        ["lead-2", { name: "Ravi" }],
      ]),
      organizerName: "Medhavya Sales",
      baseUrl: "https://app.example.com",
    });
    expect((feed.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
    expect(feed).toContain("X-WR-CALNAME:Medhavya");
    expect(feed).toContain("STATUS:TENTATIVE");
  });
});

describe("calendar deep links", () => {
  it("builds encoded Google and Outlook event links", () => {
    const google = new URL(
      googleCalendarUrl({
        meeting: baseMeeting,
        lead: { name: "Asha", company: "Acme" },
        baseUrl: "https://app.example.com",
      })
    );
    expect(google.hostname).toBe("calendar.google.com");
    expect(google.searchParams.get("action")).toBe("TEMPLATE");
    expect(google.searchParams.get("dates")).toBe("20261215T100000Z/20261215T103000Z");
    expect(google.searchParams.get("text")).toBe(baseMeeting.title);

    const outlook = new URL(
      outlookCalendarUrl({ meeting: baseMeeting, baseUrl: "https://app.example.com" })
    );
    expect(outlook.hostname).toBe("outlook.live.com");
    expect(outlook.searchParams.get("rru")).toBe("addevent");
    expect(outlook.searchParams.get("startdt")).toBe("2026-12-15T10:00:00.000Z");
  });
});

describe("calendar feed token", () => {
  it("signs and verifies tenant-scoped tokens", () => {
    const secret = "a-very-long-test-secret-value";
    const token = signCalendarFeedToken("tenant-1", secret);
    expect(verifyCalendarFeedToken(token, secret)).toEqual({ valid: true, tenantId: "tenant-1" });
    expect(verifyCalendarFeedToken(token, "another-secret-value-123").valid).toBe(false);
    expect(verifyCalendarFeedToken(`${token}x`, secret).valid).toBe(false);
    expect(verifyCalendarFeedToken("garbage", secret).valid).toBe(false);
    expect(verifyCalendarFeedToken(`${token}.extra`, secret).valid).toBe(false);
    expect(calendarFeedUrl("https://app.example.com/", "tenant-1", secret)).toBe(
      `https://app.example.com/api/calendar/${token}`
    );
  });

  it("prefers the dedicated secret and fails closed without one", () => {
    expect(calendarFeedSecret({ CALENDAR_FEED_SECRET: "x".repeat(20), CRON_SECRET: "y".repeat(20) })).toBe(
      "x".repeat(20)
    );
    expect(calendarFeedSecret({ CRON_SECRET: "y".repeat(20) })).toBe("y".repeat(20));
    expect(calendarFeedSecret({ CALENDAR_FEED_SECRET: "short", CRON_SECRET: "short" })).toBeNull();
    expect(calendarFeedSecret({})).toBeNull();
  });
});
