"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import Link from "next/link";

interface Campaign {
  id: string;
  name: string;
  objective: string | null;
  status: string;
  category: string | null;
  targetAudience: string | null;
  createdAt: string;
  _count: { campaignLeads: number };
}

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [newCampaign, setNewCampaign] = useState({
    name: "",
    objective: "",
    status: "draft",
    category: "",
    targetAudience: "",
    productName: "",
    industries: "",
    keywords: "",
    countries: "",
    dailyDiscoveryLimit: "20",
    dailyCommunicationLimit: "10",
    icpIds: [] as string[],
  });
  const [approvedIcps, setApprovedIcps] = useState<Array<{ id: string; name: string }>>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const splitCsv = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

  const fetchCampaigns = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/v1/campaigns");
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message || `Could not load campaigns (HTTP ${res.status})`);
      }
      setCampaigns(Array.isArray(data) ? data : []);
    } catch (err: any) {
      // Never show "No campaigns" when the request failed.
      setLoadError(err?.message || "Could not load campaigns");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCampaigns();
  }, [fetchCampaigns]);

  // Approved ICP profiles usable by campaigns (selection is optional).
  useEffect(() => {
    fetch("/api/v1/icps", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const rows = Array.isArray(json?.data) ? json.data : [];
        setApprovedIcps(
          rows
            .filter((icp: { status?: string }) => icp.status === "approved")
            .map((icp: { id: string; name: string }) => ({ id: icp.id, name: icp.name }))
        );
      })
      .catch(() => setApprovedIcps([]));
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/v1/campaigns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: newCampaign.name,
          objective: newCampaign.objective,
          status: "draft",
          category: newCampaign.category,
          targetAudience: newCampaign.targetAudience,
          settings: {
            productName: newCampaign.productName || null,
            industries: splitCsv(newCampaign.industries),
            keywords: splitCsv(newCampaign.keywords),
            countries: splitCsv(newCampaign.countries),
            dailyDiscoveryLimit: Number(newCampaign.dailyDiscoveryLimit) || 20,
            dailyCommunicationLimit: Number(newCampaign.dailyCommunicationLimit) || 10,
            icpIds: newCampaign.icpIds,
          },
        }),
      });
      if (res.ok) {
        setShowForm(false);
        setNewCampaign({ name: "", objective: "", status: "draft", category: "", targetAudience: "", productName: "", industries: "", keywords: "", countries: "", dailyDiscoveryLimit: "20", dailyCommunicationLimit: "10", icpIds: [] });
        await fetchCampaigns();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (id: string, current: string) => {
    try {
      const res = await fetch(`/api/v1/campaigns/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: current === "active" ? "paused" : "active" }),
      });
      if (res.ok) await fetchCampaigns();
    } catch {
      // Error handled silently
    }
  };

  const handleDelete = async (id: string) => {
    if (!await appConfirm("Are you sure you want to delete this campaign?")) return;
    try {
      const res = await fetch(`/api/v1/campaigns/${id}`, {
        method: "DELETE",
      });
      if (res.ok) await fetchCampaigns();
    } catch {
      // Error handled silently
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case "active": return "bg-green/10 text-green border-green/20";
      case "paused": return "bg-amber/10 text-amber border-amber/20";
      case "cancelled": return "bg-red/10 text-red border-red/20";
      default: return "bg-gray/10 text-gray border-gray/20";
    }
  };

  if (loading && campaigns.length === 0) {
    return (
      <div className="w-full">
        <div className="flex items-center justify-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Campaigns</h1>
          <p className="text-muted-foreground">
            Create and manage lead generation campaigns.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={() => setShowForm(!showForm)}
            className="flex items-center gap-2"
          >
            {showForm ? "Cancel" : "+"} Create Campaign
          </Button>
          <Button variant="outline" onClick={fetchCampaigns}>
            Refresh
          </Button>
        </div>
      </div>

      {showForm && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Create Campaign</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreate}>
              <div className="space-y-2">
                <Label>Campaign Name</Label>
                <Input
                  placeholder="e.g. Q1 Software ERP Campaign"
                  value={newCampaign.name}
                  onChange={(e) =>
                    setNewCampaign({ ...newCampaign, name: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Objective</Label>
                <Input
                  placeholder="e.g. Generate 50 qualified leads"
                  value={newCampaign.objective}
                  onChange={(e) =>
                    setNewCampaign({ ...newCampaign, objective: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Category</Label>
                <Input
                  placeholder="e.g. Software and IT"
                  value={newCampaign.category}
                  onChange={(e) =>
                    setNewCampaign({ ...newCampaign, category: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Target Audience</Label>
                <Input
                  placeholder="e.g. Business owners"
                  value={newCampaign.targetAudience}
                  onChange={(e) =>
                    setNewCampaign({ ...newCampaign, targetAudience: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Product / offer (from your catalogue)</Label>
                <Input
                  placeholder="e.g. Real Estate CRM"
                  value={newCampaign.productName}
                  onChange={(e) => setNewCampaign({ ...newCampaign, productName: e.target.value })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Industries (comma separated)</Label>
                  <Input
                    placeholder="e.g. realestate, softwareit"
                    value={newCampaign.industries}
                    onChange={(e) => setNewCampaign({ ...newCampaign, industries: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Countries / locations (comma separated)</Label>
                  <Input
                    placeholder="e.g. India, UAE"
                    value={newCampaign.countries}
                    onChange={(e) => setNewCampaign({ ...newCampaign, countries: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Search keywords (comma separated)</Label>
                <Input
                  placeholder="e.g. ERP, CRM, automation"
                  value={newCampaign.keywords}
                  onChange={(e) => setNewCampaign({ ...newCampaign, keywords: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Approved ICP profiles (optional)</Label>
                {approvedIcps.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No approved ICP profiles. Approve one on the ICP Profiles page to use it here.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {approvedIcps.map((icp) => (
                      <label key={icp.id} className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
                        <input
                          type="checkbox"
                          checked={newCampaign.icpIds.includes(icp.id)}
                          onChange={(e) =>
                            setNewCampaign((prev) => ({
                              ...prev,
                              icpIds: e.target.checked
                                ? [...prev.icpIds, icp.id].slice(0, 5)
                                : prev.icpIds.filter((id) => id !== icp.id),
                            }))
                          }
                        />
                        {icp.name}
                      </label>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  The campaign uses these profiles when enqueuing discovery; campaign product and location
                  restrictions still apply.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Daily discovery limit</Label>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={newCampaign.dailyDiscoveryLimit}
                    onChange={(e) => setNewCampaign({ ...newCampaign, dailyDiscoveryLimit: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Daily communication limit</Label>
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={newCampaign.dailyCommunicationLimit}
                    onChange={(e) => setNewCampaign({ ...newCampaign, dailyCommunicationLimit: e.target.value })}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Activating snapshots the matching audience. Every outreach draft still needs human approval before sending.
              </p>
              <Button type="submit" disabled={creating}>
                {creating ? "Creating..." : "Create Campaign"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {campaigns.length > 0 ? (
          campaigns.map((campaign) => (
            <Card key={campaign.id}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{campaign.name}</span>
                </div>
                <Badge variant="outline" className={statusColor(campaign.status)}>
                  {campaign.status}
                </Badge>
              </CardHeader>
              <CardContent className="pt-0 space-y-2">
                {campaign.objective && (
                  <p className="text-sm text-muted-foreground">
                    {campaign.objective}
                  </p>
                )}
                <div className="flex items-center justify-between text-sm mt-2">
                  <span className="text-muted-foreground">Audience snapshot</span>
                  <span className="font-medium">{campaign._count?.campaignLeads ?? 0} lead(s)</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Category</span>
                  <span className="text-muted-foreground">{campaign.category || "-"}</span>
                </div>
                <Separator />
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleToggle(campaign.id, campaign.status)}
                  >
                    {campaign.status === "active" ? "Pause" : "Activate"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    asChild
                  >
                    <Link href={`/campaigns/${campaign.id}`}>
                      Details
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleDelete(campaign.id)}
                  >
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        ) : loadError ? (
          <Card className="mt-6 border-destructive/40">
            <CardContent className="py-10 text-center">
              <h3 className="text-sm font-medium text-destructive">Could not load campaigns</h3>
              <p className="mt-1 text-xs text-muted-foreground">{loadError}</p>
              <Button className="mt-3" size="sm" variant="outline" onClick={fetchCampaigns}>
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="mt-6">
            <CardContent className="text-center py-12 text-muted-foreground">
              <h3 className="text-sm font-medium">No campaigns</h3>
              <p className="text-xs mt-1">
                Create your first campaign to organize leads and outreach.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
