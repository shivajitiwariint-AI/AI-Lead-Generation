"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { appConfirm } from "@/components/app-dialogs";
import { INDUSTRY_OPTIONS, formatIndustry } from "@/lib/industry";
import { Archive, Copy, Loader2, Plus, Save, Sparkles, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";

interface Icp {
  id: string;
  name: string;
  description: string | null;
  targetIndustries: string[];
  products: string[];
  locations: Array<{ city?: string; country?: string }>;
  problems: string[];
  positiveKeywords: string[];
  negativeKeywords: string[];
  excludedIndustries: string[];
  scoreThreshold: number;
  version: number;
  status: string;
  approvedAt: string | null;
}

interface FormState {
  id: string | null;
  name: string;
  description: string;
  targetIndustries: string[];
  products: string[];
  locations: string;
  problems: string;
  positiveKeywords: string;
  negativeKeywords: string;
  excludedIndustries: string[];
  intentSignals: string;
  scoreThreshold: number;
}

const emptyForm: FormState = {
  id: null,
  name: "",
  description: "",
  targetIndustries: [],
  products: [],
  locations: "",
  problems: "",
  positiveKeywords: "",
  negativeKeywords: "",
  excludedIndustries: [],
  intentSignals: "",
  scoreThreshold: 40,
};

const csv = (value: string) =>
  value.split(",").map((item) => item.trim()).filter(Boolean);

function toForm(icp: Icp): FormState {
  return {
    id: icp.id,
    name: icp.name,
    description: icp.description ?? "",
    targetIndustries: icp.targetIndustries,
    products: icp.products,
    locations: (icp.locations ?? []).map((location) => location.city || location.country || "").filter(Boolean).join(", "),
    problems: (icp.problems ?? []).join(", "),
    positiveKeywords: (icp.positiveKeywords ?? []).join(", "),
    negativeKeywords: (icp.negativeKeywords ?? []).join(", "),
    excludedIndustries: icp.excludedIndustries ?? [],
    intentSignals: ((icp as { intentSignals?: string[] }).intentSignals ?? []).join(", "),
    scoreThreshold: icp.scoreThreshold ?? 40,
  };
}

function payload(form: FormState) {
  return {
    name: form.name.trim(),
    description: form.description.trim() || null,
    targetIndustries: form.targetIndustries,
    products: form.products,
    locations: csv(form.locations).map((city) => ({ city })),
    problems: csv(form.problems),
    positiveKeywords: csv(form.positiveKeywords),
    negativeKeywords: csv(form.negativeKeywords),
    excludedIndustries: form.excludedIndustries,
    intentSignals: csv(form.intentSignals),
    scoreThreshold: form.scoreThreshold,
  };
}

export default function IcpsPage() {
  const [icps, setIcps] = useState<Icp[]>([]);
  const [catalogue, setCatalogue] = useState<string[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ queries: Array<{ query: string; rationale: string }>; summary: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLoadError(null);
      const res = await fetch("/api/v1/icps", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.status === 403) {
        // The dedicated ICP module (or RBAC) denies access: never show an empty list or the form.
        setAccessDenied(json?.error?.message || "ICP Profiles is not enabled for this company.");
        return;
      }
      setAccessDenied(null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not load ICP profiles");
      setIcps(Array.isArray(json?.data) ? json.data : []);
      setCatalogue(Array.isArray(json?.catalogueProducts) ? json.catalogueProducts : []);
    } catch (err: any) {
      setLoadError(err?.message || "Could not load ICP profiles");
      toast.error(err?.message || "Could not load ICP profiles");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!form.name.trim() || form.targetIndustries.length === 0) {
      toast.error("Give the profile a name and at least one target customer industry");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(form.id ? `/api/v1/icps/${form.id}` : "/api/v1/icps", {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(form)),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not save the profile");
      toast.success(form.id ? "Profile saved (version bumped if the definition changed)" : "Draft profile created");
      setForm(toForm(json.data));
      setPreview(null);
      await load();
    } catch (err: any) {
      toast.error(err?.message || "Could not save the profile");
    } finally {
      setSaving(false);
    }
  };

  const approve = async () => {
    if (!form.id) return;
    const ok = await appConfirm({
      title: "Approve this ICP profile?",
      message: "Approved profiles can drive search planning. Any later edit re-enters review.",
      confirmLabel: "Approve",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/icps/${form.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload(form), status: "approved" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not approve");
      toast.success("Profile approved");
      setForm(toForm(json.data));
      await load();
    } catch (err: any) {
      toast.error(err?.message || "Could not approve");
    } finally {
      setSaving(false);
    }
  };

  const clone = async (icp: Icp) => {
    const res = await fetch(`/api/v1/icps/${icp.id}/clone`, { method: "POST" });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      toast.error(json?.error?.message || "Could not clone");
      return;
    }
    toast.success("Profile cloned as a draft");
    await load();
  };

  const archive = async (icp: Icp) => {
    if (!await appConfirm({ title: "Archive profile?", message: `Archive "${icp.name}"? History is preserved.`, destructive: true, confirmLabel: "Archive" })) return;
    const res = await fetch(`/api/v1/icps/${icp.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not archive");
      return;
    }
    toast.success("Profile archived");
    if (form.id === icp.id) setForm(emptyForm);
    await load();
  };

  const previewQueries = async () => {
    if (!form.id) {
      toast.error("Save the profile first");
      return;
    }
    setPreviewing(true);
    try {
      const res = await fetch(`/api/v1/icps/${form.id}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location: csv(form.locations)[0] ?? undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not preview");
      setPreview({ queries: json.data?.queries ?? [], summary: json.summary ?? "" });
    } catch (err: any) {
      toast.error(err?.message || "Could not preview");
    } finally {
      setPreviewing(false);
    }
  };

  const activeList = useMemo(() => icps.filter((icp) => icp.status !== "archived"), [icps]);

  const toggle = (field: "targetIndustries" | "excludedIndustries" | "products", value: string) =>
    setForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(value)
        ? prev[field].filter((item) => item !== value)
        : [...prev[field], value],
    }));

  if (accessDenied) {
    return (
      <div className="w-full space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight">Ideal Customer Profiles</h1>
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium text-destructive">ICP Profiles access restricted</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{accessDenied}</p>
            <p className="mx-auto mt-2 max-w-md text-[11px] text-muted-foreground">
              Ask your administrator to enable the ICP Profiles module and check your role permissions.
            </p>
            <Button className="mt-3" size="sm" variant="outline" onClick={load}>
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Ideal Customer Profiles</h1>
        <p className="text-muted-foreground">
          Reusable target-customer profiles that drive search planning. The target industry is the
          customer&apos;s industry - independent of your own.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Profiles ({activeList.length})</CardTitle>
              <Button size="sm" onClick={() => { setForm(emptyForm); setPreview(null); }}>
                <Plus className="mr-1 h-3.5 w-3.5" /> New
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading ? (
              <div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin" /></div>
            ) : activeList.length === 0 ? (
              loadError ? (
                <div className="space-y-2 py-4">
                  <p className="text-sm text-destructive">{loadError}</p>
                  <Button size="sm" variant="outline" onClick={load}>Retry</Button>
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">No profiles yet. Create your first one.</p>
              )
            ) : (
              activeList.map((icp) => (
                <div
                  key={icp.id}
                  className={`rounded-lg border p-2 text-sm ${form.id === icp.id ? "border-primary/50 bg-primary/5" : "border-border"}`}
                >
                  <button className="w-full text-left" onClick={() => { setForm(toForm(icp)); setPreview(null); }}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="break-words font-medium" title={icp.name}>{icp.name}</span>
                      <Badge variant={icp.status === "approved" ? "default" : "secondary"} className="shrink-0">
                        {icp.status} · v{icp.version}
                      </Badge>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {icp.targetIndustries.map((industry) => formatIndustry(industry)).join(", ")} · {icp.products.length} product(s)
                    </span>
                  </button>
                  <div className="mt-1.5 flex justify-end gap-1">
                    <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => clone(icp)} title="Clone profile" aria-label={`Clone ${icp.name}`}>
                      <Copy className="h-3 w-3" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive" onClick={() => archive(icp)} title="Archive profile" aria-label={`Archive ${icp.name}`}>
                      <Archive className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{form.id ? "Edit profile" : "New profile"}</CardTitle>
              <CardDescription>Saved changes create a new version and require re-approval.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-name">Name</Label>
                  <Input id="icp-name" value={form.name} maxLength={150} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="mb-0 block text-sm font-semibold text-foreground" htmlFor="icp-threshold">Minimum qualification score</Label>
                    <output htmlFor="icp-threshold" aria-live="polite" className="rounded-md bg-primary/10 px-2 py-0.5 text-sm font-bold text-primary">{form.scoreThreshold}/100</output>
                  </div>
                  <Input id="icp-threshold" type="range" min={0} max={100} step={5} value={form.scoreThreshold} aria-valuetext={form.scoreThreshold + " out of 100"} onChange={(e) => setForm({ ...form, scoreThreshold: Number(e.target.value) })} />
                  <div className="flex justify-between text-[10px] text-muted-foreground" aria-hidden="true"><span>0 · permissive</span><span>50</span><span>100 · strict</span></div>
                  <p className="text-[11px] text-muted-foreground">Prospects scoring below this threshold are rejected. Higher values mean fewer, stronger matches.</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-description">Description</Label>
                <Textarea id="icp-description" rows={2} maxLength={3000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>

              <div className="space-y-2">
                <h3 className="border-b border-border pb-1 text-xs font-bold uppercase tracking-wider text-primary">Target customer industries</h3>
                <p className="text-[11px] text-muted-foreground">These are your customers&apos; industries - not your own company industry.</p>
                <div role="group" aria-labelledby="target-industries-label" className="flex flex-wrap gap-1.5">
                  {INDUSTRY_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className={`cursor-pointer select-none rounded-full border px-2.5 py-1 text-xs transition-colors ${form.targetIndustries.includes(option.value) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted/40"}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={form.targetIndustries.includes(option.value)}
                        onChange={() => toggle("targetIndustries", option.value)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="border-b border-border pb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Excluded industries</h3>
                <p className="text-[11px] text-muted-foreground">A target industry cannot also be excluded.</p>
                <div role="group" aria-labelledby="excluded-industries-label" className="flex flex-wrap gap-1.5">
                  {INDUSTRY_OPTIONS.filter((option) => !form.targetIndustries.includes(option.value)).map((option) => (
                    <label
                      key={option.value}
                      className={`cursor-pointer select-none rounded-full border px-2.5 py-1 text-xs transition-colors ${form.excludedIndustries.includes(option.value) ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-border text-muted-foreground hover:bg-muted/40"}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={form.excludedIndustries.includes(option.value)}
                        onChange={() => toggle("excludedIndustries", option.value)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="mb-1.5 block text-sm font-semibold text-foreground" id="associated-products-label">Associated products and services</Label>
                {catalogue.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Add products on the Company page first.</p>
                ) : (
                  <div role="group" aria-labelledby="associated-products-label" className="flex flex-wrap gap-1.5">
                    {catalogue.map((product) => (
                      <label
                        key={product}
                        className={`cursor-pointer select-none rounded-full border px-2.5 py-1 text-xs transition-colors ${form.products.includes(product) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted/40"}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={form.products.includes(product)}
                          onChange={() => toggle("products", product)}
                        />
                        {product}
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-locations">Locations (comma separated)</Label>
                  <Input id="icp-locations" placeholder="Noida, Delhi" value={form.locations} onChange={(e) => setForm({ ...form, locations: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-problems">Customer problems (comma separated)</Label>
                  <Input id="icp-problems" value={form.problems} onChange={(e) => setForm({ ...form, problems: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-positive">Positive keywords</Label>
                  <Input id="icp-positive" value={form.positiveKeywords} onChange={(e) => setForm({ ...form, positiveKeywords: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-negative">Negative keywords</Label>
                  <Input id="icp-negative" placeholder="job vacancy, internship" value={form.negativeKeywords} onChange={(e) => setForm({ ...form, negativeKeywords: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="icp-intent">Buying intent signals</Label>
                  <Input id="icp-intent" placeholder="request for quotation, implementation required" value={form.intentSignals} onChange={(e) => setForm({ ...form, intentSignals: e.target.value })} />
                  <p className="text-[11px] text-muted-foreground">Comma-separated phrases that indicate a real buying signal.</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={previewQueries} disabled={previewing || !form.id}>
                    {previewing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" />}
                    Preview queries
                  </Button>
                  {form.id && (
                    <Button size="sm" variant="outline" onClick={approve} disabled={saving}>
                      <Target className="mr-1.5 h-3.5 w-3.5" /> Approve
                    </Button>
                  )}
                </div>
                <Button size="sm" onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
                  Save profile
                </Button>
              </div>
            </CardContent>
          </Card>

          {preview && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Query preview</CardTitle>
                <CardDescription>{preview.summary}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {preview.queries.map((entry) => (
                    <li key={entry.query} className="rounded-md border border-border p-2">
                      <p className="font-medium">{entry.query}</p>
                      <p className="text-xs text-muted-foreground">{entry.rationale}</p>
                    </li>
                  ))}
                  {preview.queries.length === 0 && (
                    <li className="text-muted-foreground">
                      No query generated. Check target industries and negative keywords.
                    </li>
                  )}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
