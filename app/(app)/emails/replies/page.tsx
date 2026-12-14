"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Inbox, UserRound } from "lucide-react";

interface ReplyMessage {
  id: string;
  leadId: string | null;
  subject: string | null;
  body: string | null;
  fromAddress: string | null;
  createdAt: string;
  lead: { id: string; name: string; company: string | null; status: string } | null;
  meta: {
    classification?: {
      intent?: string;
      sentiment?: string;
      urgency?: string;
      suggestedAction?: string;
      needsHumanReview?: boolean;
      summary?: string;
      source?: string;
    };
  } | null;
}

interface ReplyStats {
  total: number;
  unmatched: number;
  byIntent: Record<string, number>;
}

const INTENTS = [
  { value: "all", label: "All" },
  { value: "interested", label: "Interested" },
  { value: "question", label: "Questions" },
  { value: "not_interested", label: "Not interested" },
  { value: "unsubscribe", label: "Unsubscribed" },
  { value: "out_of_office", label: "Out of office" },
  { value: "other", label: "Other" },
];

const intentVariant = (intent?: string) => {
  switch (intent) {
    case "interested":
      return "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300";
    case "question":
      return "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-300";
    case "not_interested":
      return "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300";
    case "unsubscribe":
      return "bg-destructive/10 text-destructive border-destructive/30";
    default:
      return "";
  }
};

const pretty = (value?: string) => (value ? value.replace(/_/g, " ") : "unknown");

export default function RepliesPage() {
  const [replies, setReplies] = useState<ReplyMessage[]>([]);
  const [stats, setStats] = useState<ReplyStats>({ total: 0, unmatched: 0, byIntent: {} });
  const [intent, setIntent] = useState("all");
  const [loading, setLoading] = useState(true);

  const fetchReplies = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (intent !== "all") params.set("intent", intent);
      const res = await fetch(`/api/v1/replies?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setReplies(data.data ?? []);
        setStats(data.stats ?? { total: 0, unmatched: 0, byIntent: {} });
      }
    } finally {
      setLoading(false);
    }
  }, [intent]);

  useEffect(() => {
    fetchReplies();
  }, [fetchReplies]);

  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Replies</h1>
        <p className="text-sm text-muted-foreground">
          Inbound replies are classified automatically. Any reply stops the lead&apos;s automated
          sequence, and unsubscribe requests are suppressed immediately.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Replies received</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{stats.total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Interested / questions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">
              {(stats.byIntent.interested ?? 0) + (stats.byIntent.question ?? 0)}
            </div>
            <p className="text-xs text-muted-foreground">need a human response</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Unmatched senders</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{stats.unmatched}</div>
            <p className="text-xs text-muted-foreground">no lead with that email</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {INTENTS.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={intent === option.value ? "default" : "outline"}
            onClick={() => setIntent(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      ) : replies.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Inbox className="mx-auto mb-2 h-6 w-6" />
            <p className="text-sm font-medium">No replies yet</p>
            <p className="text-xs mt-1">
              Configure your inbound email router to POST signed replies to
              <code className="mx-1">/api/webhooks/inbound-email</code>.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {replies.map((reply) => {
            const c = reply.meta?.classification;
            return (
              <Card key={reply.id}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-base">{reply.subject || "(no subject)"}</CardTitle>
                      <p className="text-xs text-muted-foreground mt-1">
                        {reply.lead ? (
                          <Link href={`/leads/${reply.lead.id}`} className=" inline-flex items-center gap-1">
                            <UserRound className="h-3 w-3" />
                            {reply.lead.name}
                            {reply.lead.company ? ` · ${reply.lead.company}` : ""}
                          </Link>
                        ) : (
                          <span>Unmatched sender</span>
                        )}
                        <span> · {reply.fromAddress}</span>
                        <span> · {new Date(reply.createdAt).toLocaleString()}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={intentVariant(c?.intent)}>
                        {pretty(c?.intent)}
                      </Badge>
                      {c?.urgency === "high" && <Badge variant="destructive">Urgent</Badge>}
                      {c?.needsHumanReview && <Badge variant="outline">Needs review</Badge>}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-sm whitespace-pre-wrap break-words">
                    {c?.summary || reply.body || "(no content)"}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Sentiment: {pretty(c?.sentiment)}</span>
                    <span>Suggested action: {pretty(c?.suggestedAction)}</span>
                    <span>Analysis: {c?.source === "ai" ? "AI" : "rules"}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {reply.lead && (
                      <>
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/leads/${reply.lead.id}`}>Open lead</Link>
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
