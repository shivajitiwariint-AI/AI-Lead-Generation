"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { evidenceKinds, modes, type Template } from "@/lib/ai/discovery-strategy";

const empty: Template = {
  industry: "",
  name: "",
  version: 1,
  signals: [],
  fields: [],
  modes: [...modes],
  enabled: true,
};
export default function Industries() {
  const [list, setList] = useState<Template[]>([]);
  const [item, setItem] = useState<Template>(empty);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  async function load() {
    const res = await fetch("/api/v1/admin/industries", { cache: "no-store" });
    if (!res.ok) throw new Error();
    const data = await res.json();
    setList(data);
    return data as Template[];
  }
  useEffect(() => {
    load()
      .then((data) => setItem(data[0]))
      .catch(() => toast.error("Could not load industry templates."));
  }, []);
  async function initialize() {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/admin/industries", { method: "POST" });
      if (!res.ok) throw new Error();
      toast.success((await res.json()).created + " missing templates added");
      await load();
    } catch {
      toast.error("Could not initialize templates.");
    } finally {
      setSaving(false);
    }
  }
  async function save() {
    setSaving(true);
    try {
      if (creating && list.some((t) => t.industry === item.industry))
        throw new Error("Use a unique industry code.");
      const res = await fetch("/api/v1/admin/industries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...item,
          fields: item.fields.map((s) => s.trim()).filter(Boolean),
          signals: item.signals.map((s) => s.trim()).filter(Boolean),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      const data = await load();
      setItem(data.find((t) => t.industry === item.industry) ?? empty);
      setCreating(false);
      toast.success("Template saved. Approved company profiles keep their version.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Industry templates</h1>
      <p>
        New defaults apply at the next owner approval. Disabling an industry blocks its evidence searches.
      </p>
      <Button disabled={saving} onClick={initialize} variant="outline">
        Initialize missing templates
      </Button>
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="space-y-2">
          {list.map((t) => (
            <Button
              className="w-full justify-start"
              disabled={saving}
              key={t.industry}
              variant={t.industry === item.industry ? "default" : "outline"}
              onClick={() => {
                setCreating(false);
                setItem(t);
              }}
            >
              {t.name} · v{t.version}
              {!t.enabled && " · Off"}
            </Button>
          ))}
          <Button
            disabled={saving}
            onClick={() => {
              setCreating(true);
              setItem(empty);
            }}
          >
            Add industry
          </Button>
        </div>
        <Card>
          <CardContent className="pt-6">
            <fieldset className="space-y-4 text-sm" disabled={saving}>
              <label className="block">
                Industry code
                <Input
                  value={item.industry}
                  disabled={!creating}
                  onChange={(e) => setItem({ ...item, industry: e.target.value })}
                />
              </label>
              <label className="block">
                Name
                <Input value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })} />
              </label>
              <label className="block">
                Objective
                <Input
                  value={item.objective ?? ""}
                  onChange={(e) => setItem({ ...item, objective: e.target.value || undefined })}
                />
              </label>
              <label className="block">
                Exclude
                <Input
                  value={item.negative?.join(",") ?? ""}
                  onChange={(e) =>
                    setItem({ ...item, negative: e.target.value ? e.target.value.split(",") : [] })
                  }
                />
              </label>
              <label className="block">
                Minimum score
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={item.minimum ?? 0}
                  onChange={(e) => setItem({ ...item, minimum: Number(e.target.value) })}
                />
              </label>
              <label className="block">
                <input
                  type="checkbox"
                  checked={!!item.requireExplicit}
                  onChange={(e) => setItem({ ...item, requireExplicit: e.target.checked })}
                />{" "}
                Require explicit demand
              </label>
              <label className="block">
                <input
                  type="checkbox"
                  checked={!!item.exactProduct}
                  onChange={(e) => setItem({ ...item, exactProduct: e.target.checked })}
                />{" "}
                Require a full product or keyword match
              </label>
              <p>Eligible evidence types</p>
              <div className="grid grid-cols-3 gap-2">
                {evidenceKinds.map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={(item.sources ?? evidenceKinds).includes(k)}
                      onChange={(e) =>
                        setItem({
                          ...item,
                          sources: evidenceKinds.filter((v) =>
                            v === k ? e.target.checked : (item.sources ?? evidenceKinds).includes(v),
                          ),
                        })
                      }
                    />{" "}
                    {k}
                  </label>
                ))}
              </div>
              {item.weights && (
                <>
                  <p>Score weights · must total 100</p>
                  <div className="grid grid-cols-3 gap-2">
                    {Object.entries(item.weights).map(([k, v]) => (
                      <label key={k}>
                        {k}
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          value={v}
                          onChange={(e) =>
                            setItem({ ...item, weights: { ...item.weights!, [k]: Number(e.target.value) } })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
              <label className="block">
                Buying signals, comma separated
                <Input
                  value={item.signals.join(",")}
                  onChange={(e) => setItem({ ...item, signals: e.target.value.split(",") })}
                />
              </label>
              <label className="block">
                Evidence fields, comma separated
                <Input
                  value={item.fields.join(",")}
                  onChange={(e) => setItem({ ...item, fields: e.target.value.split(",") })}
                />
              </label>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {modes.map((mode) => (
                  <label key={mode} className="capitalize">
                    <input
                      type="checkbox"
                      checked={item.modes.includes(mode)}
                      onChange={(e) =>
                        setItem({
                          ...item,
                          modes: e.target.checked
                            ? [...item.modes, mode]
                            : item.modes.filter((m) => m !== mode),
                        })
                      }
                    />{" "}
                    {mode}
                  </label>
                ))}
              </div>
              <label className="block">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(e) => setItem({ ...item, enabled: e.target.checked })}
                />{" "}
                Enabled
              </label>
              <Button onClick={save}>Save new version</Button>
            </fieldset>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
