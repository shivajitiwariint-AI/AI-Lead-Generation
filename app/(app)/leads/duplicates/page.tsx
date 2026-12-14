"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { appConfirm } from "@/components/app-dialogs";
import { ArrowLeft, Check, GitMerge, RefreshCw, Users } from "lucide-react";
import { toast } from "sonner";

interface DuplicateLead {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  status: string | null;
}

interface DuplicateGroup {
  leads: DuplicateLead[];
  confidence: number;
  reasons: string[];
}

export default function DuplicatesPage() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [primaryChoice, setPrimaryChoice] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/leads/duplicates", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not load duplicates");
      setPrimaryChoice({});
      setGroups(Array.isArray(json?.data) ? json.data : []);
    } catch (err: any) {
      toast.error(err?.message || "Could not load duplicates");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const merge = async (group: DuplicateGroup, index: number, confirmConflicts: boolean) => {
    const primaryId = primaryChoice[index] ?? group.leads[0].id;
    const duplicateIds = group.leads.map((lead) => lead.id).filter((id) => id !== primaryId);
    if (duplicateIds.length === 0) return;
    {
      const primary = group.leads.find((lead) => lead.id === primaryId);
      const ok = await appConfirm({
        title: confirmConflicts?"Keep the primary values and merge?":"Merge these leads?",
        message: `Keep “${primary?.name}” and merge ${duplicateIds.length} duplicate record(s) into it? Their history moves to the primary, and pending drafts/follow-ups for the duplicates are canceled. This cannot be undone.`,
        confirmLabel: "Merge",
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy(group.leads.map((l) => l.id).join("|"));
    try {
      const res = await fetch("/api/v1/leads/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryId, duplicateIds, confirmConflicts }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Merge failed");
      toast.success(
        `Merged ${json.mergedLeadIds.length} lead(s) · ${json.canceledFollowups} follow-up(s) canceled · ${json.canceledMessages} draft(s) stopped`
      );
      await load();
    } catch (err: any) {
      toast.error(err?.message || "Merge failed", {
        description: confirmConflicts ? undefined : "You can retry while keeping the primary's values.",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/leads" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="mr-1 h-4 w-4" /> Leads
          </Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Duplicate review</h1>
          <p className="text-muted-foreground">
            Probable duplicates from this workspace. Nothing is merged automatically - review each pair.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={loading ? "mr-2 h-4 w-4 animate-spin" : "mr-2 h-4 w-4"} /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Users className="mx-auto mb-2 h-6 w-6" />
            <p className="text-sm font-medium">No probable duplicates</p>
            <p className="mt-1 text-xs">
              Matching uses verified email, phone, website domain and normalized company name.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((group, index) => {
            const isBusy = busy === group.leads.map((l) => l.id).join("|");
            const primaryId = primaryChoice[index] ?? group.leads[0].id;
            return (
              <Card key={group.leads.map((l) => l.id).join("|")}>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base">
                      {group.leads.length} records · {Math.round(group.confidence * 100)}% confidence
                    </CardTitle>
                    <div className="flex flex-wrap gap-1">
                      {group.reasons.map((reason) => (
                        <Badge key={reason} variant="secondary">
                          {reason}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <CardDescription>Choose the record to keep, then merge.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    {group.leads.map((lead) => (
                      <label
                        key={lead.id}
                        className={`cursor-pointer rounded-lg border p-3 text-sm transition-colors ${
                          primaryId === lead.id
                            ? "border-primary/50 bg-primary/5"
                            : "border-border hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{lead.name}</span>
                          <input
                            type="radio"
                            name={`primary-${index}`}
                            checked={primaryId === lead.id}
                            onChange={() =>
                              setPrimaryChoice((previous) => ({ ...previous, [index]: lead.id }))
                            }
                            aria-label={`Keep ${lead.name}`}
                          />
                        </div>
                        <p className="text-muted-foreground">{lead.company ?? "No company"}</p>
                        <p className="text-xs text-muted-foreground">
                          {lead.email ?? "no email"} · {lead.phone ?? "no phone"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {lead.website ?? "no website"} · status {lead.status ?? "unknown"}
                        </p>
                        {primaryId === lead.id && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                            <Check className="h-3 w-3" /> Kept as primary
                          </p>
                        )}
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="outline" disabled={isBusy} onClick={() => merge(group, index, true)}>
                      Merge, keep primary values
                    </Button>
                    <Button size="sm" disabled={isBusy} onClick={() => merge(group, index, false)}>
                      <GitMerge className="mr-1.5 h-3.5 w-3.5" /> Review &amp; merge
                    </Button>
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
