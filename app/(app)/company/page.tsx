"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Save, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { INDUSTRY_OPTIONS, formatIndustry } from "@/lib/industry";
import { Switch } from "@/components/ui/switch";

type Offer = {
  name: string;
  description?: string;
  keywords?: string[];
  industry?: string;
  targetCustomer?: string;
  problemSolved?: string;
  features?: string[];
  demoUrl?: string;
  screenshots?: string[];
  videoDemoUrl?: string;
  startingPrice?: number | null;
  currency?: string;
  billingModel?: string;
  monthlySubscription?: boolean;
  serviceScope?: string;
  proposalTemplate?: string;
  active?: boolean;
};
type Objective = { objective: string; targetMetric?: string; horizon?: string };

type Property = { key: string; value: string };

interface Profile {
  industry?: string | null;
  website?: string | null;
  description?: string | null;
  products?: Offer[] | null;
  services?: Offer[] | null;
  properties?: Property[] | null;
  salesObjectives?: Objective[] | null;
  targetMarket?: { segments?: string[]; locations?: string[]; companySizes?: string[]; notes?: string } | null;
}

type CompletenessSection = {
  key: string;
  label: string;
  status: "complete" | "partial" | "missing";
  detail: string;
  impact: string;
};

type BusinessSuggestion = {
  id: string;
  section: string;
  label: string;
  value: unknown;
  rationale: string;
  source: string;
  appliesTo: "company" | "icp" | "info";
  apply?:
    | { field: "description" }
    | { field: "targetMarket"; key: "segments" | "locations" | "companySizes" }
    | { field: "salesObjectives" }
    | { field: "properties" }
    | { field: "catalogue"; key: "products" | "services"; name: string };
};

const asList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => (typeof item === "string" ? item : JSON.stringify(item))) : [String(value)];

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block space-y-1 text-xs font-medium text-foreground">
    {label}
    {children}
    {hint && <span className="block text-[11px] font-normal text-muted-foreground">{hint}</span>}
  </label>
);

export default function CompanyPage() {
  const [profile, setProfile] = useState<Profile>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/company-profile");
        if (res.ok) {
          const data = await res.json();
          setProfile(data ?? {});
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const update = (patch: Partial<Profile>) => setProfile((p) => ({ ...p, ...patch }));

  const [completeness, setCompleteness] = useState<{
    score: number;
    sections: CompletenessSection[];
  } | null>(null);
  const [suggestions, setSuggestions] = useState<BusinessSuggestion[] | null>(null);
  const [selectedSuggestions, setSelectedSuggestions] = useState<string[]>([]);
  const [suggestBusy, setSuggestBusy] = useState(false);

  const loadContext = async () => {
    try {
      const res = await fetch("/api/v1/business-context");
      if (!res.ok) return;
      const json = await res.json();
      setCompleteness(json.completeness ?? null);
    } catch {
      /* completeness is advisory */
    }
  };
  useEffect(() => {
    loadContext();
  }, []);

  const loadSuggestions = async () => {
    setSuggestBusy(true);
    try {
      const res = await fetch("/api/v1/business-context", { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not analyze the business context");
      const rows: BusinessSuggestion[] = json.suggestions ?? [];
      setSuggestions(rows);
      setCompleteness(json.completeness ?? null);
      setSelectedSuggestions(rows.filter((row) => row.appliesTo === "company").map((row) => row.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not analyze the business context");
    } finally {
      setSuggestBusy(false);
    }
  };

  const applySuggestions = () => {
    const chosen = (suggestions ?? []).filter(
      (row) => selectedSuggestions.includes(row.id) && row.apply
    );
    if (!chosen.length) {
      toast.info("Select at least one suggestion to apply.");
      return;
    }
    const next: Profile = {
      ...profile,
      products: [...(profile.products ?? [])],
      services: [...(profile.services ?? [])],
      properties: [...(profile.properties ?? [])],
      salesObjectives: [...(profile.salesObjectives ?? [])],
      targetMarket: { ...(profile.targetMarket ?? {}) },
    };
    for (const suggestion of chosen) {
      const apply = suggestion.apply!;
      if (apply.field === "description") {
        next.description = String(suggestion.value);
      } else if (apply.field === "targetMarket") {
        const existing = next.targetMarket?.[apply.key] ?? [];
        next.targetMarket = {
          ...next.targetMarket,
          [apply.key]: Array.from(new Set([...existing, ...asList(suggestion.value)])),
        };
      } else if (apply.field === "salesObjectives") {
        const rows = (suggestion.value as Objective[]).filter(
          (row) => !(next.salesObjectives ?? []).some((item) => item.objective === row.objective)
        );
        next.salesObjectives = [...(next.salesObjectives ?? []), ...rows];
      } else if (apply.field === "properties") {
        const rows = suggestion.value as Property[];
        next.properties = [
          ...(next.properties ?? []).filter((item) => !rows.some((row) => row.key === item.key)),
          ...rows,
        ];
      } else if (apply.field === "catalogue") {
        const key = apply.key;
        next[key] = (next[key] ?? []).map((item) =>
          item.name === apply.name
            ? {
                ...item,
                keywords: Array.from(new Set([...(item.keywords ?? []), ...asList(suggestion.value)])),
              }
            : item
        );
      }
    }
    setProfile(next);
    toast.success("Applied to the form. Review the fields and press Save profile.");
  };

  const save = async () => {
    setSaving(true);
    try {
      // Send only the fields the profile endpoint understands. The GET response
      // also contains id/timestamps, and saving the raw industry key avoids
      // writing a display label back to the database.
      const payload = {
        industry: profile.industry ?? null,
        website: profile.website ?? null,
        description: profile.description ?? null,
        products: profile.products ?? null,
        services: profile.services ?? null,
        properties: profile.properties ?? null,
        salesObjectives: profile.salesObjectives ?? null,
        targetMarket: profile.targetMarket ?? null,
      };
      const res = await fetch("/api/v1/company-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Save failed");
      toast.success("Company profile saved");
      await loadContext();
    } catch {
      toast.error("Could not save profile");
    } finally {
      setSaving(false);
    }
  };

  const addItem = (key: "products" | "services", item: Offer) =>
    update({ [key]: [...(profile[key] ?? []), item] } as any);
  const removeItem = (key: "products" | "services", i: number) =>
    update({ [key]: (profile[key] ?? []).filter((_, idx) => idx !== i) } as any);

  const splitCsv = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

  // Shared Products/Services catalogue editor (Master Phase 4 fields).
  // Inactive offerings are kept in the catalogue but excluded from matching.
  const renderOfferList = (key: "products" | "services", label: string) => {
    const items = profile[key] ?? [];
    const setField = (i: number, patch: Partial<Offer>) => {
      const next = [...items];
      next[i] = { ...next[i], ...patch };
      update({ [key]: next } as any);
    };
    return (
      <div className="space-y-3">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">No {label.toLowerCase()} yet.</p>
        )}
        {items.map((item, i) => (
          <details key={i} open className="space-y-2 rounded-lg border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              {item.name || `${label.slice(0, -1)} #${i + 1}`}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {item.active === false ? "inactive" : "active"}
              </span>
            </summary>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                aria-label={`${label.slice(0, -1)} name`}
                placeholder={`${label.slice(0, -1)} name`}
                value={item.name}
                onChange={(e: any) => setField(i, { name: e.target.value })}
              />
              <Input
                aria-label="Description"
                placeholder="Description"
                value={item.description ?? ""}
                onChange={(e: any) => setField(i, { description: e.target.value })}
              />
              <div className="flex gap-2">
                <Input
                  aria-label="Keywords (comma)"
                  placeholder="Keywords (comma)"
                  value={(item.keywords ?? []).join(", ")}
                  onChange={(e: any) => setField(i, { keywords: splitCsv(e.target.value) })}
                />
                <Button size="icon" variant="ghost" aria-label="Remove item" onClick={() => removeItem(key, i)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                aria-label="Industry (optional)"
                placeholder="Industry (optional)"
                value={item.industry ?? ""}
                onChange={(e: any) => setField(i, { industry: e.target.value })}
              />
              <Input
                aria-label="Target customer"
                placeholder="Target customer"
                value={item.targetCustomer ?? ""}
                onChange={(e: any) => setField(i, { targetCustomer: e.target.value })}
              />
              <Input
                aria-label="Problem solved"
                placeholder="Problem solved"
                value={item.problemSolved ?? ""}
                onChange={(e: any) => setField(i, { problemSolved: e.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                aria-label="Features (comma separated)"
                placeholder="Features (comma separated)"
                value={(item.features ?? []).join(", ")}
                onChange={(e: any) => setField(i, { features: splitCsv(e.target.value) })}
              />
              <Input
                aria-label="Demo URL (optional)"
                placeholder="Demo URL (optional)"
                value={item.demoUrl ?? ""}
                onChange={(e: any) => setField(i, { demoUrl: e.target.value })}
              />
              <Input
                aria-label="Video demo URL (optional)"
                placeholder="Video demo URL (optional)"
                value={item.videoDemoUrl ?? ""}
                onChange={(e: any) => setField(i, { videoDemoUrl: e.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                aria-label="Starting price (optional)"
                placeholder="Starting price (optional)"
                type="number"
                min="0"
                value={item.startingPrice ?? ""}
                onChange={(e: any) =>
                  setField(i, {
                    startingPrice: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
              <Input
                aria-label="Currency (e.g. INR)"
                placeholder="Currency (e.g. INR)"
                value={item.currency ?? ""}
                onChange={(e: any) => setField(i, { currency: e.target.value })}
              />
              <Input
                aria-label="Billing model (e.g. subscription)"
                placeholder="Billing model (e.g. subscription)"
                value={item.billingModel ?? ""}
                onChange={(e: any) => setField(i, { billingModel: e.target.value })}
              />
              <Input
                aria-label="Screenshots (comma-separated URLs)"
                placeholder="Screenshots (comma-separated URLs)"
                value={(item.screenshots ?? []).join(", ")}
                onChange={(e: any) => setField(i, { screenshots: splitCsv(e.target.value) })}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label="Service scope"
                placeholder="Service scope"
                value={item.serviceScope ?? ""}
                onChange={(e: any) => setField(i, { serviceScope: e.target.value })}
              />
              <Input
                aria-label="Proposal template notes (optional)"
                placeholder="Proposal template notes (optional)"
                value={item.proposalTemplate ?? ""}
                onChange={(e: any) => setField(i, { proposalTemplate: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={item.active !== false}
                  onCheckedChange={(v: boolean) => setField(i, { active: v })}
                />
                Active (used for matching)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={item.monthlySubscription === true}
                  onCheckedChange={(v: boolean) => setField(i, { monthlySubscription: v })}
                />
                Monthly subscription
              </label>
            </div>
          </details>
        ))}
      </div>
    );
  };

  if (loading && Object.keys(profile).length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Company Registration</h1>
          <p className="text-muted-foreground">
            Define your industry, products, services, properties and sales objectives. The AI uses this to qualify and match leads.
          </p>
        </div>
        <Button onClick={save} disabled={saving}>
          <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save profile"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Business context completeness
          </CardTitle>
          <CardDescription>
            What your company profile already gives to search planning and qualification, and what is
            still missing. Nothing here is saved automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-semibold">{completeness?.score ?? 0}%</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${completeness?.score ?? 0}%` }} />
            </div>
          </div>
          <ul className="grid gap-2 md:grid-cols-2">
            {(completeness?.sections ?? [])
              .filter((section) => section.status !== "complete")
              .map((section) => (
                <li key={section.key} className="rounded-md border border-border p-2 text-xs">
                  <p className="flex items-center gap-1 font-medium">
                    {section.status === "missing" ? (
                      <AlertTriangle className="h-3 w-3 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 text-amber-600" />
                    )}
                    {section.label} · {section.status}
                  </p>
                  <p className="text-muted-foreground">{section.detail}</p>
                  <p className="text-muted-foreground">Affects: {section.impact}</p>
                </li>
              ))}
            {completeness && completeness.sections.every((section) => section.status === "complete") && (
              <li className="text-xs text-muted-foreground">All business context sections are complete.</li>
            )}
          </ul>
          <Button variant="outline" onClick={loadSuggestions} disabled={suggestBusy}>
            <Sparkles className="mr-2 h-4 w-4" /> {suggestBusy ? "Analyzing…" : "AI Business Setup · suggest missing details"}
          </Button>
          {suggestions && (
            <div className="space-y-3 rounded-md border border-border p-3">
              {suggestions.length === 0 && (
                <p className="text-xs text-muted-foreground">No missing detail could be suggested from your current data.</p>
              )}
              {Array.from(new Set(suggestions.map((row) => row.section))).map((section) => (
                <div key={section} className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section}</p>
                  {suggestions
                    .filter((row) => row.section === section)
                    .map((row) => (
                      <label key={row.id} className="flex items-start gap-2 text-xs">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={selectedSuggestions.includes(row.id)}
                          onChange={(event) =>
                            setSelectedSuggestions((current) =>
                              event.target.checked
                                ? [...current, row.id]
                                : current.filter((id) => id !== row.id)
                            )
                          }
                        />
                        <span>
                          <span className="font-medium">{row.label}</span>: {asList(row.value).join(", ")}
                          <span className="text-muted-foreground"> · {row.rationale}</span>
                          {row.appliesTo === "icp" && (
                            <span className="text-muted-foreground"> · apply on the ICP Profiles page</span>
                          )}
                        </span>
                      </label>
                    ))}
                </div>
              ))}
              <Button size="sm" onClick={applySuggestions} disabled={!selectedSuggestions.length}>
                Apply selected to form
              </Button>
              <p className="text-[11px] text-muted-foreground">
                Suggestions come from your own catalogue, approved ICPs and the registered industry
                template. Nothing is saved until you press Save profile, and existing values are kept.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Basics</CardTitle>
            <CardDescription>Who you are and what you sell</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="industry">Industry</Label>
              <Select
                value={profile.industry ?? ""}
                onValueChange={(v: string) => update({ industry: v })}
              >
                <SelectTrigger id="industry" title="Choose your industry">
                  <SelectValue placeholder="Select an industry" />
                </SelectTrigger>
                <SelectContent>
                  {INDUSTRY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                  {profile.industry &&
                    !INDUSTRY_OPTIONS.some((o) => o.value === profile.industry) && (
                      <SelectItem value={profile.industry}>
                        {formatIndustry(profile.industry)}
                      </SelectItem>
                    )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Used by the AI to qualify leads and pick the right outreach playbook.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="website">Website</Label>
              <Input
                id="website"
                value={profile.website ?? ""}
                onChange={(e: any) => update({ website: e.target.value })}
                placeholder="https://example.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Company description</Label>
              <Textarea
                id="description"
                value={profile.description ?? ""}
                onChange={(e: any) => update({ description: e.target.value })}
                placeholder="What you do, who you serve, your differentiators"
                rows={4}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Target Market</CardTitle>
            <CardDescription>Who the AI should look for</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Segments (comma separated)</Label>
              <Input
                value={(profile.targetMarket?.segments ?? []).join(", ")}
                onChange={(e: any) =>
                  update({
                    targetMarket: {
                      ...(profile.targetMarket ?? {}),
                      segments: e.target.value
                        .split(",")
                        .map((s: string) => s.trim())
                        .filter(Boolean),
                    },
                  })
                }
                placeholder="SMEs, Enterprise, Agencies"
              />
            </div>
            <div className="space-y-2">
              <Label>Locations (comma separated)</Label>
              <Input
                value={(profile.targetMarket?.locations ?? []).join(", ")}
                onChange={(e: any) =>
                  update({
                    targetMarket: {
                      ...(profile.targetMarket ?? {}),
                      locations: e.target.value
                        .split(",")
                        .map((s: string) => s.trim())
                        .filter(Boolean),
                    },
                  })
                }
                placeholder="India, UAE, UK"
              />
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                value={profile.targetMarket?.notes ?? ""}
                onChange={(e: any) =>
                  update({
                    targetMarket: { ...(profile.targetMarket ?? {}), notes: e.target.value },
                  })
                }
                rows={3}
                placeholder="Ideal customer profile notes"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Products</CardTitle>
            <CardDescription>Offer catalog used for lead matching</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => addItem("products", { name: "", description: "", keywords: [] })}
          >
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">{renderOfferList("products", "Products")}</CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Services</CardTitle>
            <CardDescription>Services you offer</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => addItem("services", { name: "", description: "", keywords: [] })}
          >
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">{renderOfferList("services", "Services")}</CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Properties</CardTitle>
            <CardDescription>Key/value attributes (locations, certifications, capacity, …)</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              update({ properties: [...(profile.properties ?? []), { key: "", value: "" }] })
            }
          >
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {(profile.properties ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">No properties yet.</p>
          )}
          {(profile.properties ?? []).map((p, i) => (
            <div key={i} className="flex gap-2">
              <Input
                aria-label="Key (e.g. Headquarters)"
                placeholder="Key (e.g. Headquarters)"
                value={p.key}
                onChange={(e: any) => {
                  const next = [...(profile.properties ?? [])];
                  next[i] = { ...next[i], key: e.target.value };
                  update({ properties: next });
                }}
              />
              <Input
                aria-label="Value"
                placeholder="Value"
                value={p.value}
                onChange={(e: any) => {
                  const next = [...(profile.properties ?? [])];
                  next[i] = { ...next[i], value: e.target.value };
                  update({ properties: next });
                }}
              />
              <Button
                size="icon"
                variant="ghost"
                onClick={() =>
                  update({ properties: (profile.properties ?? []).filter((_, idx) => idx !== i) })
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Sales Objectives</CardTitle>
            <CardDescription>What the AI should optimise for</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => update({ salesObjectives: [...(profile.salesObjectives ?? []), { objective: "" }] })}
          >
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {(profile.salesObjectives ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">No objectives yet.</p>
          )}
          {(profile.salesObjectives ?? []).map((o, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-3">
              <Input
                aria-label="Objective (e.g. Close 20 deals)"
                placeholder="Objective (e.g. Close 20 deals)"
                value={o.objective}
                onChange={(e: any) => {
                  const next = [...(profile.salesObjectives ?? [])];
                  next[i] = { ...next[i], objective: e.target.value };
                  update({ salesObjectives: next });
                }}
              />
              <Input
                aria-label="Target metric"
                placeholder="Target metric"
                value={o.targetMetric ?? ""}
                onChange={(e: any) => {
                  const next = [...(profile.salesObjectives ?? [])];
                  next[i] = { ...next[i], targetMetric: e.target.value };
                  update({ salesObjectives: next });
                }}
              />
              <div className="flex gap-2">
                <Input
                  aria-label="Horizon (e.g. Q1)"
                  placeholder="Horizon (e.g. Q1)"
                  value={o.horizon ?? ""}
                  onChange={(e: any) => {
                    const next = [...(profile.salesObjectives ?? [])];
                    next[i] = { ...next[i], horizon: e.target.value };
                    update({ salesObjectives: next });
                  }}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    update({ salesObjectives: (profile.salesObjectives ?? []).filter((_, idx) => idx !== i) })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
