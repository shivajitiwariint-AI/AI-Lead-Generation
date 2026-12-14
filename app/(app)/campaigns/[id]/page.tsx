"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft } from "lucide-react";

interface CampaignDetail {
  id: string;
  name: string;
  objective: string | null;
  status: string;
  category: string | null;
  targetAudience: string | null;
  settings: Record<string, any> | null;
  createdAt: string;
  _count: { campaignLeads: number };
  reporting: {
    audienceByStatus: Record<string, number>;
    messagesByStatus: Record<string, number>;
    followupsByStatus: Record<string, number>;
  };
  recentLeads: {
    linkedAt: string;
    linkStatus: string;
    lead: {
      id: string;
      name: string;
      company: string | null;
      email: string | null;
      status: string;
      score: number;
    } | null;
  }[];
}

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const fetchCampaign = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/campaigns/${params.id}`);
      if (res.ok) {
        setCampaign(await res.json());
      } else if (res.status === 404) {
        setError("Campaign not found");
      } else {
        setError("Unable to load campaign");
      }
    } catch {
      setError("Unable to load campaign");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    fetchCampaign();
  }, [fetchCampaign]);

  const toggleStatus = async () => {
    if (!campaign) return;
    setToggling(true);
    try {
      const res = await fetch(`/api/v1/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: campaign.status === "active" ? "paused" : "active",
        }),
      });
      if (res.ok) await fetchCampaign();
    } finally {
      setToggling(false);
    }
  };

  const settings = campaign?.settings ?? {};
  const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : "—");
  const countRows = (map: Record<string, number> | undefined) =>
    map && Object.keys(map).length > 0 ? Object.entries(map) : [];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="w-full space-y-4">
        <Link href="/campaigns" className="inline-flex items-center text-sm text-muted-foreground ">
          <ArrowLeft className="h-4 w-4 mr-1" /> Back to campaigns
        </Link>
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            {error ?? "Campaign not found"}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/campaigns" className="inline-flex items-center text-sm text-muted-foreground ">
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to campaigns
          </Link>
          <h1 className="text-2xl font-semibold mt-1">{campaign.name}</h1>
          {campaign.objective && (
            <p className="text-sm text-muted-foreground">{campaign.objective}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">{campaign.status}</Badge>
          <Button size="sm" variant="outline" onClick={toggleStatus} disabled={toggling}>
            {campaign.status === "active" ? "Pause" : "Activate"}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Audience snapshot</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{campaign._count.campaignLeads}</div>
            <p className="text-xs text-muted-foreground">eligible lead(s) linked</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Outreach messages</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">
              {Object.values(campaign.reporting.messagesByStatus).reduce((a, b) => a + b, 0)}
            </div>
            <p className="text-xs text-muted-foreground">
              {countRows(campaign.reporting.messagesByStatus)
                .map(([status, n]) => `${status}: ${n}`)
                .join(" · ") || "none yet"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Follow-ups</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">
              {Object.values(campaign.reporting.followupsByStatus).reduce((a, b) => a + b, 0)}
            </div>
            <p className="text-xs text-muted-foreground">
              {countRows(campaign.reporting.followupsByStatus)
                .map(([status, n]) => `${status.replace(/_/g, " ")}: ${n}`)
                .join(" · ") || "none yet"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Targeting &amp; limits</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 text-sm">
          <div>
            <div className="text-muted-foreground">Product / offer</div>
            <div className="font-medium">{settings.productName ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Category</div>
            <div className="font-medium">{campaign.category ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Industries</div>
            <div className="font-medium">{list(settings.industries)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Countries / locations</div>
            <div className="font-medium">{list(settings.countries)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Search keywords</div>
            <div className="font-medium">{list(settings.keywords)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Daily discovery / communication</div>
            <div className="font-medium">
              {settings.dailyDiscoveryLimit ?? 20} / {settings.dailyCommunicationLimit ?? 10}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Schedule</div>
            <div className="font-medium">every {settings.scheduleEveryHours ?? 24}h</div>
          </div>
          <div>
            <div className="text-muted-foreground">Approval</div>
            <div className="font-medium">Human approval required</div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Audience &amp; activity</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground mb-4">
            {countRows(campaign.reporting.audienceByStatus).map(([status, n]) => (
              <Badge key={status} variant="outline">
                {status}: {n}
              </Badge>
            ))}
          </div>
          <Separator className="mb-3" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b border-border">
                  <th className="py-2 text-muted-foreground font-medium">Lead</th>
                  <th className="py-2 text-muted-foreground font-medium">Company</th>
                  <th className="py-2 text-muted-foreground font-medium">Status</th>
                  <th className="py-2 text-muted-foreground font-medium">Linked</th>
                </tr>
              </thead>
              <tbody>
                {campaign.recentLeads.length > 0 ? (
                  campaign.recentLeads.map((row, i) => (
                    <tr key={`${row.lead?.id ?? i}`} className="border-b border-border">
                      <td className="py-2">
                        {row.lead ? (
                          <Link href={`/leads/${row.lead.id}`} className=" font-medium">
                            {row.lead.name}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2 text-muted-foreground">{row.lead?.company ?? "—"}</td>
                      <td className="py-2">
                        <Badge variant="outline">{row.linkStatus}</Badge>
                      </td>
                      <td className="py-2 text-muted-foreground">
                        {new Date(row.linkedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted-foreground">
                      No audience snapshot yet. Activate the campaign to snapshot eligible leads.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
