"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { IntegrationStatusBadge, type ConnectionStatus } from "@/components/integration-status";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Play,
  RefreshCw,
  ServerOff,
  Square,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface InstalledModel {
  name: string;
  size: number | null;
  parameterSize: string | null;
  capabilities: string[];
}

interface DbModel {
  id: string;
  modelKey: string;
  displayName: string;
  enabled: boolean;
  availability: string;
  availabilityReason: string | null;
  lastSeenAt: string | null;
}

interface Run {
  id: string;
  modelKey: string;
  purpose: string;
  status: string;
  error: string | null;
  response: string | null;
  latencyMs: number | null;
  createdAt: string;
  finishedAt: string | null;
}

interface StatusPayload {
  workspaces: { tenantId: string; online: boolean }[];
  desiredState: string;
  worker: {
    id: string;
    workerId: string;
    online: boolean;
    status: string;
    ollamaBaseUrl: string;
    ollamaReachable: boolean;
    installedModels: InstalledModel[];
    lastHeartbeatAt: string | null;
    lastError: string | null;
  } | null;
  provider: { id: string; enabled: boolean; displayName: string } | null;
  models: DbModel[];
  installedModels: InstalledModel[];
  latestRuns: Run[];
}

const RUN_STATUS: Record<string, ConnectionStatus> = {
  queued: "TESTING",
  running: "TESTING",
  connected: "CONNECTED",
  model_unavailable: "MODEL_UNAVAILABLE",
  network_error: "NETWORK_ERROR",
  failed: "CONNECTION_FAILED",
};

function formatSize(bytes: number | null): string {
  if (!bytes) return "";
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function OllamaWorkerCard({ scope, companies, onSelect }: {
  scope: string;
  companies: { id: string; name: string }[];
  onSelect: (id: string) => void;
}) {
  const scopeName = scope === "platform" ? "Platform" : companies.find(c => c.id === scope)?.name ?? "Company";
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(new AbortController());
  const request = useCallback(async (path: string, init?: RequestInit) => {
    const { signal } = requests.current;
    const res = await fetch(`/api/v1/ollama/${path}?tenantId=${encodeURIComponent(scope)}`, {
      cache: "no-store", ...init, signal,
    });
    const json = await res.json().catch(() => null);
    signal.throwIfAborted();
    if (!res.ok || !json) throw new Error(json?.error?.message || "Ollama worker request failed");
    return json;
  }, [scope]);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [controlling, setControlling] = useState(false);
  const [activeRun, setActiveRun] = useState<Run | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const json = await request("status");
      setStatus(json.data);
      setError(null);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setStatus(null);
      setError(err?.message || "Could not load worker status");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    requests.current = new AbortController();
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      requests.current.abort();
      clearInterval(timer);
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, [load]);

  const setDesiredState = async (desiredState: "running" | "stopped") => {
    setControlling(true);
    try {
      await request("worker", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desiredState }),
      });
      toast.success(
        desiredState === "running"
          ? "Start requested - the supervisor starts the worker shortly"
          : "Stop requested - the worker stops shortly"
      );
      await load();
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      toast.error(err?.message || "Could not change the worker state");
    } finally {
      setControlling(false);
    }
  };

  const syncModels = async () => {
    setSyncing(true);
    try {
      await request("sync", { method: "POST" });
      toast.success("Model sync queued - the worker will refresh installed models");
      setTimeout(() => { if (!requests.current.signal.aborted) void load(); }, 5000);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      toast.error(err?.message || "Could not queue a model sync");
    } finally {
      setSyncing(false);
    }
  };

  const pollRun = (runId: string) => {
    if (pollTimer.current) clearInterval(pollTimer.current);
    let attempts = 0;
    pollTimer.current = setInterval(async () => {
      attempts++;
      try {
        const json = await request(`runs/${runId}`);
        const run: Run & { terminal: boolean } = json.data;
        setActiveRun(run);
        if (run.terminal || attempts > 60) {
          if (pollTimer.current) clearInterval(pollTimer.current);
          setTesting(false);
          if (run.status === "connected") {
            toast.success(`Ollama inference succeeded (${run.latencyMs ?? "?"} ms)`);
          } else {
            toast.error(run.error || `Ollama inference ${run.status.replace(/_/g, " ")}`);
          }
          await load();
        }
      } catch (err: any) {
      if (err?.name === "AbortError") return;
        if (pollTimer.current) clearInterval(pollTimer.current);
        setTesting(false);
        toast.error(err?.message || "Could not read the run");
      }
    }, 3000);
  };

  const testInference = async () => {
    setTesting(true);
    setActiveRun(null);
    try {
      const json = await request("test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      toast.message(`Test queued for ${json.modelKey} - waiting for the worker`);
      pollRun(json.runId);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setTesting(false);
      toast.error(err?.message || "Could not queue the Ollama test");
    }
  };

  if (loading) {
    return (
      <Card id="ollama-worker">
        <CardContent className="flex h-20 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return <Card id="ollama-worker"><CardContent className="flex items-center justify-between gap-3 py-5">
      <p role="alert">Ollama · {scopeName} · {error}</p>
      <Button size="sm" variant="outline" onClick={load}>Retry</Button>
    </CardContent></Card>;
  }

  const worker = status?.worker ?? null;
  const online = Boolean(worker?.online);
  const reachable = online && Boolean(worker?.ollamaReachable);
  const ready = reachable && status?.desiredState !== "stopped";
  const installed = reachable ? status?.installedModels ?? [] : [];
  const unavailable = (status?.models ?? []).filter((m) => m.availability === "unavailable");
  const latestRun = activeRun ?? status?.latestRuns?.[0] ?? null;

  return (
    <Card id="ollama-worker" className="scroll-mt-24">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4 text-primary" /> Ollama local worker · {scopeName}
            </CardTitle>
            <CardDescription>
              {scope === "platform"
                ? "Each company has its own worker. Choose a company here or under Credential scope to manage it."
                : "This workspace queues jobs for its local Ollama worker. The worker connects out to collect them."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                "gap-1",
                online
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-border text-muted-foreground"
              )}
            >
              {online ? <CheckCircle2 className="h-3 w-3" /> : <ServerOff className="h-3 w-3" />}
              {online ? "Worker online" : worker ? "Worker offline" : "No worker registered"}
            </Badge>
            {!online ? null : reachable ? (
              <Badge variant="outline">Ollama reachable</Badge>
            ) : (
              <Badge variant="outline" className="text-amber-700 dark:text-amber-300">
                Ollama unreachable
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {scope === "platform" && (
          <div className="flex flex-wrap gap-2">
            {status?.workspaces?.map(({ tenantId, online }) => {
              const company = companies.find(c => c.id === tenantId);
              return company && (
                <Button key={tenantId} size="sm" variant="outline" onClick={() => onSelect(tenantId)}>
                  <span className={cn("mr-2 h-2 w-2 rounded-full", online ? "bg-emerald-500" : "bg-muted-foreground")} />
                  {company.name} · Worker {online ? "online" : "offline"}
                </Button>
              );
            })}
          </div>
        )}
        {!worker && scope !== "platform" && <p>Start the local supervisor with this company&apos;s workspace ID or slug.</p>}
        {worker && <>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-md border border-border bg-muted/20 p-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Last heartbeat</p>
            <p className="font-medium">
              {worker?.lastHeartbeatAt
                ? new Date(worker.lastHeartbeatAt).toLocaleString()
                : "Never"}
            </p>
          </div>
          <div className="rounded-md border border-border bg-muted/20 p-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Worker id</p>
            <p className="truncate font-medium" title={worker?.workerId}>
              {worker?.workerId ?? "Not registered"}
            </p>
          </div>
          <div className="rounded-md border border-border bg-muted/20 p-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Ollama endpoint</p>
            <p className="font-medium">{worker?.ollamaBaseUrl ?? "http://127.0.0.1:11434"}</p>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            {reachable ? `Installed models (${installed.length})` : "Installed models unknown"}
          </p>
          {installed.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5" /> {reachable ? "No models installed on the worker." : "Waiting for a successful Ollama check."}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {installed.map((model) => (
                <Badge key={model.name} variant="secondary" className="gap-1">
                  {model.name}
                  {model.parameterSize ? ` · ${model.parameterSize}` : ""}
                  {formatSize(model.size) ? ` · ${formatSize(model.size)}` : ""}
                </Badge>
              ))}
            </div>
          )}
        </div>

        {unavailable.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Other catalogue models missing on this worker ({unavailable.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {unavailable.slice(0, 12).map((model) => (
                <Badge
                  key={model.id}
                  variant="outline"
                  className="text-muted-foreground"
                  title={model.availabilityReason ?? undefined}
                >
                  {model.modelKey}
                </Badge>
              ))}
            </div>
          </div>
        )}

        </>}
        {(worker || scope !== "platform") && <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={status?.desiredState === "stopped" ? "default" : "destructive"}
            onClick={() =>
              setDesiredState(status?.desiredState === "stopped" ? "running" : "stopped")
            }
            disabled={controlling}
            title="Writes the desired state; the local supervisor enforces it"
          >
            {controlling ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : status?.desiredState === "stopped" ? (
              <Play className="mr-1.5 h-3.5 w-3.5" />
            ) : (
              <Square className="mr-1.5 h-3.5 w-3.5" />
            )}
            {status?.desiredState === "stopped" ? "Start worker" : "Stop worker"}
          </Button>
          <Button size="sm" variant="outline" onClick={syncModels} disabled={syncing || !ready}>
            {syncing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Sync Models
          </Button>
          <Button size="sm" onClick={testInference} disabled={testing || !ready || !status?.provider?.enabled || installed.length === 0}>
            {testing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Terminal className="mr-1.5 h-3.5 w-3.5" />
            )}
            Test Inference
          </Button>
          <span className="text-[11px] text-muted-foreground">
            {status?.desiredState === "stopped" ? "Stop requested. The supervisor controls the worker."
              : !online ? "Waiting for the local supervisor to start the worker."
              : !reachable ? "Start Ollama on the worker machine."
              : !status?.provider?.enabled ? "Enable the Ollama provider to test."
              : "Test Inference runs a real request on an installed model."}
          </span>
        </div>}

        {latestRun && (
          <div className="rounded-md border border-border p-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                Latest run · {latestRun.modelKey} · {latestRun.purpose}
              </span>
              <IntegrationStatusBadge status={RUN_STATUS[latestRun.status] ?? "CONFIGURED"} />
            </div>
            {latestRun.response && (
              <p className="mt-1 break-words text-muted-foreground">
                Response: {latestRun.response.slice(0, 200)}
              </p>
            )}
            {latestRun.error && (
              <p className="mt-1 break-words text-destructive">{latestRun.error}</p>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              {latestRun.latencyMs !== null ? `${latestRun.latencyMs} ms · ` : ""}
              {new Date(latestRun.createdAt).toLocaleString()}
            </p>
          </div>
        )}

        {worker?.lastError && (
          <p className="text-xs text-amber-700 dark:text-amber-300">Worker: {worker.lastError}</p>
        )}
      </CardContent>
    </Card>
  );
}
