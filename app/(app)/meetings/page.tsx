"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import {
  formatInTimezone,
  googleCalendarUrl,
  outlookCalendarUrl,
  utcToZonedInput,
  zonedTimeToUtc,
} from "@/lib/meetings";

interface Meeting {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  notes?: string | null;
  timezone: string;
  location?: string | null;
  meetingUrl?: string | null;
  outcome?: string | null;
  cancelReason?: string | null;
  createdBy: string;
  leadId: string;
  lead?: { id: string; name: string; company?: string | null; email?: string | null } | null;
}

interface LeadOption {
  id: string;
  name: string;
  company?: string | null;
}

const TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
];

const DURATIONS = [30, 45, 60, 90];

const browserTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

const emptyForm = (timezone: string) => ({
  leadId: "",
  title: "",
  startLocal: "",
  duration: 30,
  timezone,
  location: "",
  meetingUrl: "",
  notes: "",
});

function MeetingsContent() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [leads, setLeads] = useState<LeadOption[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState(() => emptyForm(browserTimezone()));
  const [reschedule, setReschedule] = useState<{ id: string; local: string } | null>(null);
  const [feed, setFeed] = useState<{ feedUrl?: string; webcalUrl?: string; error?: string } | null>(
    null
  );

  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const qs = filter === "all" ? "" : `?status=${encodeURIComponent(filter)}`;
        const [meetingsRes, leadsRes] = await Promise.all([
          fetch(`/api/v1/meetings${qs}`),
          fetch("/api/v1/leads?limit=100"),
        ]);
        if (meetingsRes.ok) {
          const d = await meetingsRes.json();
          setMeetings(Array.isArray(d.data) ? d.data : []);
        }
        if (leadsRes.ok) {
          const d = await leadsRes.json();
          setLeads(Array.isArray(d.data) ? d.data : []);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetch("/api/v1/meetings/feed")
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error?.message || "Calendar feed unavailable");
        setFeed({ feedUrl: data.feedUrl, webcalUrl: data.webcalUrl });
      })
      .catch((err: any) => setFeed({ error: err?.message || "Calendar feed unavailable" }));
  }, []);

  const create = async () => {
    if (!form.leadId) return toast.error("Choose a lead");
    if (!form.title.trim()) return toast.error("Give the meeting a title");
    if (!form.startLocal) return toast.error("Pick a start time");
    setSaving(true);
    try {
      const startsAt = zonedTimeToUtc(form.startLocal, form.timezone);
      const endsAt = new Date(startsAt.getTime() + form.duration * 60 * 1000);
      const res = await fetch("/api/v1/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: form.leadId,
          title: form.title.trim(),
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          timezone: form.timezone,
          location: form.location.trim() || null,
          meetingUrl: form.meetingUrl.trim() || null,
          notes: form.notes.trim() || null,
          status: "scheduled",
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Could not create the meeting");
      toast.success("Meeting scheduled");
      setForm(emptyForm(form.timezone));
      await load(true);
    } catch (err: any) {
      toast.error(err?.message || "Could not create the meeting");
    } finally {
      setSaving(false);
    }
  };

  const patch = async (
    meeting: Meeting,
    body: Record<string, unknown>,
    successMessage: string
  ) => {
    setBusyId(meeting.id);
    try {
      const res = await fetch(`/api/v1/meetings/${meeting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Update failed");
      toast.success(successMessage);
      setReschedule(null);
      await load(true);
    } catch (err: any) {
      toast.error(err?.message || "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  const complete = async (meeting: Meeting) => {
    const outcome = await appPrompt("Outcome (required) — e.g. Interested, proposal to send:");
    if (!outcome?.trim()) return;
    patch(meeting, { status: "completed", outcome: outcome.trim() }, "Meeting completed");
  };

  const cancel = async (meeting: Meeting) => {
    const reason = await appPrompt("Why is this meeting being canceled? (required)");
    if (!reason?.trim()) return;
    patch(meeting, { status: "canceled", cancelReason: reason.trim() }, "Meeting canceled");
  };

  const saveReschedule = (meeting: Meeting) => {
    if (!reschedule || reschedule.id !== meeting.id || !reschedule.local) return;
    const startsAt = zonedTimeToUtc(reschedule.local, meeting.timezone);
    const durationMinutes = Math.max(
      5,
      Math.round((new Date(meeting.endsAt).getTime() - new Date(meeting.startsAt).getTime()) / 60000)
    );
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60 * 1000);
    patch(
      meeting,
      { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
      "Meeting rescheduled"
    );
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy");
    }
  };

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === form.leadId),
    [leads, form.leadId]
  );

  if (loading && meetings.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Meetings</h1>
          <p className="text-muted-foreground">
            Schedule, reschedule and close discovery calls. Export to any calendar with ICS.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => load(true)} disabled={refreshing}>
          <RefreshCw className={refreshing ? "mr-1.5 h-3.5 w-3.5 animate-spin" : "mr-1.5 h-3.5 w-3.5"} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <CalendarPlus className="h-5 w-5 text-primary" /> Schedule a meeting
          </CardTitle>
          <CardDescription>
            Times are entered in the selected timezone and stored as absolute instants.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Lead</Label>
              <Select
                value={form.leadId}
                onValueChange={(leadId) => {
                  const lead = leads.find((l) => l.id === leadId);
                  setForm((prev) => ({
                    ...prev,
                    leadId,
                    title:
                      prev.title ||
                      (lead ? `Discovery call - ${lead.name}` : prev.title),
                  }));
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose a lead" />
                </SelectTrigger>
                <SelectContent>
                  {leads.length === 0 ? (
                    <SelectItem value="__none__" disabled>
                      No leads yet
                    </SelectItem>
                  ) : (
                    leads.map((lead) => (
                      <SelectItem key={lead.id} value={lead.id}>
                        {lead.name}
                        {lead.company ? ` · ${lead.company}` : ""}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meeting-title">Title</Label>
              <Input
                id="meeting-title"
                value={form.title}
                maxLength={300}
                placeholder="Discovery call"
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meeting-start">Starts</Label>
              <Input
                id="meeting-start"
                type="datetime-local"
                value={form.startLocal}
                onChange={(e) => setForm((prev) => ({ ...prev, startLocal: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Duration</Label>
                <Select
                  value={String(form.duration)}
                  onValueChange={(v) => setForm((prev) => ({ ...prev, duration: Number(v) }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATIONS.map((minutes) => (
                      <SelectItem key={minutes} value={String(minutes)}>
                        {minutes} min
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Timezone</Label>
                <Select
                  value={form.timezone}
                  onValueChange={(timezone) => setForm((prev) => ({ ...prev, timezone }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from(new Set([browserTimezone(), ...TIMEZONES])).map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meeting-location">Location</Label>
              <Input
                id="meeting-location"
                value={form.location}
                maxLength={300}
                placeholder="Office, Google Meet…"
                onChange={(e) => setForm((prev) => ({ ...prev, location: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meeting-url">Meeting link</Label>
              <Input
                id="meeting-url"
                type="url"
                value={form.meetingUrl}
                maxLength={500}
                placeholder="https://meet.google.com/…"
                onChange={(e) => setForm((prev) => ({ ...prev, meetingUrl: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="meeting-notes">Notes / agenda</Label>
              <Textarea
                id="meeting-notes"
                rows={2}
                maxLength={5000}
                value={form.notes}
                placeholder="What should be covered?"
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {form.startLocal
                ? `${formatInTimezone(
                    zonedTimeToUtc(form.startLocal, form.timezone),
                    form.timezone
                  )} · ${form.timezone}${selectedLead ? ` · ${selectedLead.name}` : ""}`
                : "Scheduling moves the lead to Meeting scheduled."}
            </p>
            <Button onClick={create} disabled={saving || !form.leadId || !form.startLocal}>
              {saving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <CalendarPlus className="mr-1.5 h-3.5 w-3.5" />
              )}
              Schedule
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Link2 className="h-5 w-5 text-primary" /> Calendar subscription
          </CardTitle>
          <CardDescription>
            Subscribe once and every meeting appears in Google Calendar or Outlook.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {feed?.feedUrl ? (
            <div className="space-y-2">
              <code className="block overflow-x-auto rounded-md border border-border bg-muted/40 p-2 text-xs">
                {feed.feedUrl}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => copy(feed.feedUrl!, "Feed URL")}>
                  <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy feed URL
                </Button>
                {feed.webcalUrl && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={feed.webcalUrl}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open in calendar app
                    </a>
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                The link is a bearer secret for this workspace&apos;s meetings. Rotating the feed
                secret revokes it.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {feed?.error ??
                "Calendar feed unavailable. An owner or admin can set CALENDAR_FEED_SECRET."}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        {["all", "proposed", "scheduled", "completed", "canceled"].map((status) => (
          <Button
            key={status}
            size="sm"
            variant={filter === status ? "default" : "outline"}
            onClick={() => setFilter(status)}
          >
            {status === "all" ? "All" : status}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Meetings ({meetings.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {meetings.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No meetings yet. Schedule one above or let AI propose them from hot leads.
            </p>
          )}
          {meetings.map((m) => {
            const google = googleCalendarUrl({ meeting: m, lead: m.lead, baseUrl });
            const outlook = outlookCalendarUrl({ meeting: m, lead: m.lead, baseUrl });
            const busy = busyId === m.id;
            return (
              <div key={m.id} className="rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {m.title} —{" "}
                      <Link href={`/leads/${m.leadId}`} className="">
                        {m.lead?.name ?? m.leadId.slice(0, 8)}
                      </Link>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <Clock className="mr-1 inline h-3 w-3" />
                      {formatInTimezone(new Date(m.startsAt), m.timezone)} –{" "}
                      {formatInTimezone(new Date(m.endsAt), m.timezone, { timeStyle: "short", dateStyle: undefined })} ·{" "}
                      {m.timezone} · {m.createdBy === "ai" ? "proposed by AI" : "by a person"}
                    </p>
                    {m.location && <p className="text-xs text-muted-foreground">{m.location}</p>}
                    {m.meetingUrl && (
                      <a
                        href={m.meetingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary "
                      >
                        {m.meetingUrl}
                      </a>
                    )}
                    {m.notes && <p className="mt-1 text-xs text-muted-foreground">{m.notes}</p>}
                    {m.outcome && (
                      <p className="mt-1 text-xs">
                        <span className="font-medium">Outcome:</span> {m.outcome}
                      </p>
                    )}
                    {m.cancelReason && (
                      <p className="mt-1 text-xs text-destructive">
                        <span className="font-medium">Canceled:</span> {m.cancelReason}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={
                      m.status === "scheduled"
                        ? "default"
                        : m.status === "canceled"
                          ? "destructive"
                          : "secondary"
                    }
                  >
                    {m.status}
                  </Badge>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {m.status === "proposed" && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => patch(m, { status: "scheduled" }, "Meeting confirmed")}
                    >
                      <CheckCircle2 className="mr-1 h-3 w-3" /> Confirm
                    </Button>
                  )}
                  {m.status !== "canceled" && m.status !== "completed" && (
                    <>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => complete(m)}>
                        Mark done
                      </Button>
                      <Button size="sm" variant="destructive" disabled={busy} onClick={() => cancel(m)}>
                        <XCircle className="mr-1 h-3 w-3" /> Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setReschedule(
                            reschedule?.id === m.id
                              ? null
                              : {
                                  id: m.id,
                                  local: utcToZonedInput(new Date(m.startsAt), m.timezone),
                                }
                          )
                        }
                      >
                        Reschedule
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" asChild>
                    <a href={`/api/v1/meetings/${m.id}/ics`} download title="Download ICS event">
                      <Download className="mr-1 h-3 w-3" /> ICS
                    </a>
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <a href={google} target="_blank" rel="noreferrer" title="Add to Google Calendar">
                      Google
                    </a>
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <a href={outlook} target="_blank" rel="noreferrer" title="Add to Outlook Calendar">
                      Outlook
                    </a>
                  </Button>
                </div>

                {reschedule?.id === m.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border p-2">
                    <Input
                      type="datetime-local"
                      className="h-8 w-auto"
                      value={reschedule.local}
                      onChange={(e) =>
                        setReschedule((prev) =>
                          prev ? { ...prev, local: e.target.value } : prev
                        )
                      }
                      aria-label="New start time"
                    />
                    <span className="text-xs text-muted-foreground">{m.timezone}</span>
                    <Button size="sm" disabled={busy} onClick={() => saveReschedule(m)}>
                      Save new time
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

export default function MeetingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      }
    >
      <MeetingsContent />
    </Suspense>
  );
}
