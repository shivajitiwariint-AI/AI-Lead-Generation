"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AiBackground } from "@/components/ai-background";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Building2, Check } from "lucide-react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { humanizeCode, titleCaseWords } from "@/lib/humanize";

interface Workspace { tenantId: string; name: string; slug: string; status: string }

export default function SelectWorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      }
    >
      <SelectWorkspaceContent />
    </Suspense>
  );
}

function SelectWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, update } = useSession();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/workspaces");
        if (res.ok) {
          const d = await res.json();
          const list: Workspace[] = d.data ?? [];
          setWorkspaces(list);
          setSelected(d.current ?? list[0]?.tenantId ?? null);
          // If only one workspace, auto-select and continue
          if (list.length <= 1 && list[0]) {
            await choose(list[0].tenantId, true);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const choose = async (tenantId: string, auto = false) => {
    setSaving(true);
    try {
      await update({ tenantId });
      const cb = searchParams.get("callbackUrl");
      const target = cb && cb.startsWith("/") ? cb : "/dashboard";
      if (!auto) toast.success("Workspace selected");
      router.replace(target);
    } catch {
      toast.error("Could not switch workspace");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4">
      <AiBackground />
      <div className="relative w-full max-w-lg motion-safe:animate-fade-up">
        <Card>
          <CardHeader className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl brand-fill shadow-sm">
              <Building2 className="h-6 w-6 text-primary-foreground" />
            </div>
            <CardTitle className="text-foreground">Select your workspace</CardTitle>
            <CardDescription className="text-muted-foreground">
              You belong to multiple companies. Choose which one to work in.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {workspaces.map((w) => (
              <button
                key={w.tenantId}
                onClick={() => setSelected(w.tenantId)}
                className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition-all ${
                  selected === w.tenantId
                    ? "border-primary bg-primary/10"
                    : "border-border bg-secondary/50 hover:border-primary/40 hover:bg-accent"
                }`}
              >
                <div>
                  <p className="font-medium text-foreground">{titleCaseWords(w.name)}</p>
                  <p className="text-xs text-muted-foreground">{w.slug} · {humanizeCode(w.status)}</p>
                </div>
                {selected === w.tenantId && <Check className="h-5 w-5 text-primary" />}
              </button>
            ))}
            <Button
              className="w-full font-semibold"
              onClick={() => selected && choose(selected)}
              disabled={!selected || saving}
            >
              {saving ? "Switching…" : "Continue"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
