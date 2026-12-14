"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Check, Loader2, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";

interface Plan {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  priceMonthly: number | null;
  priceAnnual: number | null;
  supportLevel: string | null;
  currency: string;
  ctaLabel: string | null;
  active: boolean;
  featured: boolean;
  sortOrder: number;
  features: string[];
  limits: Record<string, unknown> | null;
}

interface FormState {
  id: string | null;
  name: string;
  description: string;
  priceMonthly: string;
  priceAnnual: string;
  supportLevel: string;
  ctaLabel: string;
  sortOrder: string;
  features: string;
  active: boolean;
  featured: boolean;
}

const emptyForm: FormState = {
  id: null,
  name: "",
  description: "",
  priceMonthly: "",
  priceAnnual: "",
  supportLevel: "",
  ctaLabel: "",
  sortOrder: "0",
  features: "",
  active: true,
  featured: false,
};

function toPerks(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
}

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/plans");
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not load plans");
      setPlans(
        (Array.isArray(body?.data) ? body.data : []).map((plan: Plan) => ({
          ...plan,
          features: toPerks(plan.features),
        }))
      );
    } catch (error: any) {
      toast.error(error.message || "Could not load plans");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const startCreate = () => setForm({ ...emptyForm, sortOrder: String(plans.length) });

  const startEdit = (plan: Plan) =>
    setForm({
      id: plan.id,
      name: plan.name,
      description: plan.description ?? "",
      priceMonthly: plan.priceMonthly === null ? "" : String(plan.priceMonthly),
      priceAnnual: plan.priceAnnual === null || plan.priceAnnual === undefined ? "" : String(plan.priceAnnual),
      supportLevel: plan.supportLevel ?? "",
      ctaLabel: plan.ctaLabel ?? "",
      sortOrder: String(plan.sortOrder ?? 0),
      features: toPerks(plan.features).join("\n"),
      active: plan.active,
      featured: plan.featured,
    });

  const submit = async () => {
    if (!form) return;
    if (!form.name.trim()) {
      toast.error("Plan name is required");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        priceMonthly: form.priceMonthly === "" ? null : Number(form.priceMonthly),
        priceAnnual: form.priceAnnual === "" ? null : Number(form.priceAnnual),
        supportLevel: form.supportLevel.trim() || null,
        ctaLabel: form.ctaLabel.trim() || null,
        sortOrder: Number(form.sortOrder) || 0,
        features: form.features
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        active: form.active,
        featured: form.featured,
      };

      const res = await fetch(
        form.id ? `/api/v1/admin/plans/${form.id}` : "/api/v1/admin/plans",
        {
          method: form.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Save failed");

      toast.success(form.id ? "Plan updated" : "Plan created");
      setForm(null);
      await load();
    } catch (error: any) {
      toast.error(error.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const toggleField = async (plan: Plan, field: "active" | "featured") => {
    try {
      const res = await fetch(`/api/v1/admin/plans/${plan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: !plan[field] }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Update failed");
      setPlans((current) =>
        current.map((item) => (item.id === plan.id ? { ...item, [field]: !plan[field] } : item))
      );
    } catch (error: any) {
      toast.error(error.message || "Update failed");
    }
  };

  const remove = async (plan: Plan) => {
    if (!await appConfirm(`Delete the "${plan.name}" plan? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/v1/admin/plans/${plan.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Delete failed");
      toast.success(`${plan.name} deleted`);
      await load();
    } catch (error: any) {
      toast.error(error.message || "Delete failed");
    }
  };

  const summary = useMemo(
    () => ({
      total: plans.length,
      published: plans.filter((plan) => plan.active).length,
      featured: plans.find((plan) => plan.featured)?.name ?? "None",
    }),
    [plans]
  );

  return (
    <div className="w-full">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Plans &amp; Pricing</h1>
          <p className="mt-1 text-muted-foreground">
            These plans power the public pricing section. Prices are shown in {plans[0]?.currency ?? "INR"} per month.
          </p>
        </div>
        <Button onClick={startCreate}>
          <Plus className="mr-2 h-4 w-4" /> New plan
        </Button>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total plans</p>
            <p className="text-2xl font-semibold">{summary.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Published on site</p>
            <p className="text-2xl font-semibold">{summary.published}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Highlighted plan</p>
            <p className="text-2xl font-semibold">{summary.featured}</p>
          </CardContent>
        </Card>
      </div>

      {form && (
        <Card className="mb-6 border-primary/40">
          <CardHeader className="flex flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>{form.id ? "Edit plan" : "Create plan"}</CardTitle>
              <CardDescription>
                Users see these details on the landing page pricing cards.
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setForm(null)} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="plan-name">Name</Label>
                <Input
                  id="plan-name"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="Professional"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-price">Monthly price (₹)</Label>
                <Input
                  id="plan-price"
                  type="number"
                  min={0}
                  value={form.priceMonthly}
                  onChange={(event) => setForm({ ...form, priceMonthly: event.target.value })}
                  placeholder="Leave empty for Custom pricing"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="plan-price-annual">Annual price (₹)</Label>
                <Input
                  id="plan-price-annual"
                  type="number"
                  min={0}
                  value={form.priceAnnual}
                  onChange={(event) => setForm({ ...form, priceAnnual: event.target.value })}
                  placeholder="Leave empty if annual billing is not offered"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-support">Support level</Label>
                <Input
                  id="plan-support"
                  value={form.supportLevel}
                  onChange={(event) => setForm({ ...form, supportLevel: event.target.value })}
                  placeholder="Standard / Priority / Dedicated"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="plan-description">Short description</Label>
              <Input
                id="plan-description"
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="For growing businesses."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="plan-perks">What&apos;s included (one per line)</Label>
              <Textarea
                id="plan-perks"
                rows={4}
                value={form.features}
                onChange={(event) => setForm({ ...form, features: event.target.value })}
                placeholder={"Up to 10,000 leads\nAutomated outreach\nPriority support"}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="plan-cta">Button label</Label>
                <Input
                  id="plan-cta"
                  value={form.ctaLabel}
                  onChange={(event) => setForm({ ...form, ctaLabel: event.target.value })}
                  placeholder="Start free"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-order">Sort order</Label>
                <Input
                  id="plan-order"
                  type="number"
                  value={form.sortOrder}
                  onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
                />
              </div>
              <div className="space-y-3 pt-6">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="plan-active">Published</Label>
                  <Switch
                    id="plan-active"
                    checked={form.active}
                    onCheckedChange={(checked) => setForm({ ...form, active: checked })}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="plan-featured">Highlight</Label>
                  <Switch
                    id="plan-featured"
                    checked={form.featured}
                    onCheckedChange={(checked) => setForm({ ...form, featured: checked })}
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setForm(null)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                {saving ? "Saving…" : form.id ? "Save changes" : "Create plan"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : plans.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Sparkles className="h-8 w-8 text-primary" />
            <p className="font-medium">No plans yet</p>
            <p className="text-sm text-muted-foreground">
              Create your first plan to publish pricing on the landing page.
            </p>
            <Button className="mt-2" onClick={startCreate}>
              <Plus className="mr-2 h-4 w-4" /> New plan
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => (
            <Card key={plan.id} className={plan.featured ? "border-primary/60" : undefined}>
              <CardHeader className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    {plan.name}
                    {plan.featured && <Badge>Highlighted</Badge>}
                  </CardTitle>
                  <Badge variant={plan.active ? "default" : "secondary"}>
                    {plan.active ? "Published" : "Hidden"}
                  </Badge>
                </div>
                <CardDescription>{plan.description || "No description"}</CardDescription>
                <p className="pt-1 text-2xl font-semibold">
                  {plan.priceMonthly === null
                    ? "Custom"
                    : `${new Intl.NumberFormat("en-IN", { style: "currency", currency: plan.currency || "INR", maximumFractionDigits: 0 }).format(plan.priceMonthly)}`}
                  {plan.priceMonthly !== null && (
                    <span className="text-sm font-normal text-muted-foreground"> / month</span>
                  )}
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {plan.features.slice(0, 6).map((perk) => (
                    <li key={perk} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 flex-none text-primary" />
                      {perk}
                    </li>
                  ))}
                  {plan.features.length === 0 && <li>No perks configured</li>}
                </ul>

                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button size="sm" variant="outline" onClick={() => startEdit(plan)}>
                    <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleField(plan, "active")}>
                    {plan.active ? "Unpublish" : "Publish"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toggleField(plan, "featured")}
                    disabled={!plan.active}
                    title={!plan.active ? "Publish the plan first" : undefined}
                  >
                    {plan.featured ? "Remove highlight" : "Highlight"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto text-destructive"
                    onClick={() => remove(plan)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
