"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  IntegrationStatusBadge,
  IntegrationTestDetails,
  type ConnectionStatus,
  type TestResultShape,
} from "@/components/integration-status";
import { IntegrationHealthSummary } from "@/components/integration-health-summary";
import { OllamaWorkerCard } from "@/components/ollama-worker-card";
import {
  Plus,
  Trash2,
  Edit2,
  ShieldCheck,
  RefreshCw,
  Key,
  Settings,
  Link as LinkIcon,
  BarChart3,
  Play,
  StopCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { PublicChat } from "@/components/public-chat";

const PROVIDER_INFO: Record<string, { description: string; icon: string }> = {
  anthropic: {
    description: "Anthropic Claude - Advanced reasoning and analysis",
    icon: "ShieldCheck",
  },
  google_gemini: {
    description: "Google Gemini - Multimodal AI with large context",
    icon: "ShieldCheck",
  },
  xai_grok: {
    description: "xAI Grok - Real-time knowledge and reasoning",
    icon: "ShieldCheck",
  },
  ollama: {
    description: "Ollama - Local/self-hosted models",
    icon: "ShieldCheck",
  },
  groq: {
    description: "Groq - Ultra-fast inference (GPT-OSS, Llama, Qwen)",
    icon: "ShieldCheck",
  },
  openai: {
    description: "OpenAI - GPT models (optional provider)",
    icon: "ShieldCheck",
  },
};

interface AITestResult {
  status: string;
  success: boolean;
  httpStatus: number | null;
  error: string | null;
  latencyMs: number | null;
  modelKey: string | null;
  testedAt: string;
}

interface AIProvider {
  id: string;
  providerKey: string;
  displayName: string;
  enabled: boolean;
  models: Array<{ id: string; modelKey: string; displayName: string; enabled: boolean }>;
  credentialSource: "company" | "platform" | "environment" | "none";
  testResult: AITestResult | null;
  modelTestResults: AITestResult[];
  _count: { credentials: number };
}

interface CompanyOption {
  id: string;
  name: string;
}

const PLATFORM_SCOPE = "platform";

export default function AIProvidersPage() {
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [newProvider, setNewProvider] = useState({
    providerKey: "anthropic",
    displayName: "",
    enabled: true,
  });
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showKeyForm, setShowKeyForm] = useState<Record<string, boolean>>({});
  const [settingKey, setSettingKey] = useState<string | null>(null);
  const [scope, setScope] = useState(PLATFORM_SCOPE);
  const scopeReadyRef = useRef(false);
  const [testing, setTesting] = useState(false);
  const chooseScope = (value: string) => {
    if (!value || value === scope || scopeLocked) return;
    setShowForm(false);
    setTestAll(null);
    setProviders([]);
    setLoading(true);
    setScope(value);
    setKeyInputs({});
    setShowKeyForm({});
  };
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [testAll, setTestAll] = useState<{
    running: boolean;
    index: number;
    total: number;
    current: string | null;
  } | null>(null);

  const scopeLocked = Boolean(creating || settingKey || testAll?.running || testing);
  const fetchProviders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/v1/admin/ai/providers?tenantId=${encodeURIComponent(scope)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setProviders(data);
      } else throw new Error();
    } catch {
      setProviders([]);
      toast.error("Could not load providers for this scope.");
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    fetchProviders();
  }, [fetchProviders]);

  useEffect(() => {
    fetch("/api/v1/admin/companies", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const rows = Array.isArray(json?.data) ? json.data : [];
        setCompanies(rows.map((row: any) => ({ id: String(row.id), name: String(row.name) })));
        try {
          const saved = localStorage.getItem("ai-providers-scope");
          if (saved && (saved === PLATFORM_SCOPE || rows.some((row: any) => String(row.id) === saved))) setScope(saved);
        } catch {}
        scopeReadyRef.current = true;
      })
      .catch(() => setCompanies([]));
  }, []);

  useEffect(() => {
    if (!scopeReadyRef.current) return;
    try { localStorage.setItem("ai-providers-scope", scope); } catch {}
  }, [scope]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/v1/admin/ai/providers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(newProvider),
      });
      if (res.ok) {
        setShowForm(false);
        setNewProvider({ providerKey: "anthropic", displayName: "", enabled: true });
        await fetchProviders();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSetKey = async (id: string) => {
    const key = keyInputs[id]?.trim();
    if (!key) {
      toast.error("Enter an API key first");
      return;
    }
    setSettingKey(id);
    try {
      const res = await fetch(`/api/v1/admin/ai/providers/${id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          apiKey: key,
          tenantId: scope === PLATFORM_SCOPE ? null : scope,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        toast.success(`API key saved (${d.masked ?? "****"})`);
        setKeyInputs((prev) => ({ ...prev, [id]: "" }));
        setShowKeyForm((prev) => ({ ...prev, [id]: false }));
        await fetchProviders();
      } else {
        const d = await res.json().catch(() => null);
        toast.error(d?.error?.message || "Could not save key");
      }
    } finally {
      setSettingKey(null);
    }
  };

  const handleToggle = async (id: string, current: boolean) => {
    try {
      const res = await fetch(`/api/v1/admin/ai/providers/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ enabled: !current }),
      });
      if (res.ok) await fetchProviders();
    } catch {
      // Error handled silently
    }
  };

  const handleDelete = async (id: string) => {
    if (!await appConfirm("Are you sure you want to delete this provider?")) return;
    try {
      const res = await fetch(`/api/v1/admin/ai/providers/${id}`, {
        method: "DELETE",
      });
      if (res.ok) await fetchProviders();
    } catch {
      // Error handled silently
    }
  };

  const handleTestConnection = async (id: string) => {
    setTesting(true);
    try {
      const res = await fetch(`/api/v1/admin/ai/providers/${id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: scope === PLATFORM_SCOPE ? null : scope }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) throw new Error(result?.error?.message || "Connection test failed");
      if (result.status === "CONNECTED") toast.success("Provider connected (live response)");
      else
        toast.message(`Provider: ${String(result.status ?? "failed").toLowerCase().replace(/_/g, " ")}`, {
          description: result.error ?? undefined,
        });
      await fetchProviders();
    } catch (e: any) {
      toast.error(e.message || "Connection test failed");
    } finally {
      setTesting(false);
    }
  };

  const testAllProviders = async () => {
    if (testAll?.running) return;
    const candidates = providers.filter(
      (provider) => provider.enabled && provider.credentialSource !== "none"
    );
    if (!candidates.length) {
      toast.message("No enabled, configured providers to test");
      return;
    }
    const scopeName = scope === PLATFORM_SCOPE ? "the platform" : companies.find((c) => c.id === scope)?.name ?? "this company";
    const confirmed = await appConfirm(
      `Test ${candidates.length} provider(s) for ${scopeName}?\n\n` +
        candidates.map((c) => `• ${c.displayName}`).join("\n") +
        "\n\nEach test makes ONE minimal real inference call and may consume provider tokens or credits. The configured AI budget is enforced before any call. Continue?"
    );
    if (!confirmed) return;

    setTestAll({ running: true, index: 0, total: candidates.length, current: null });
    let succeeded = 0;
    let failed = 0;
    for (let i = 0; i < candidates.length; i++) {
      const provider = candidates[i];
      setTestAll({ running: true, index: i, total: candidates.length, current: provider.displayName });
      try {
        const res = await fetch(`/api/v1/admin/ai/providers/${provider.id}/test`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenantId: scope === PLATFORM_SCOPE ? null : scope }),
        });
        const result = await res.json().catch(() => null);
        if (res.ok && result?.success) succeeded++;
        else failed++;
      } catch {
        failed++;
      }
    }
    setTestAll({ running: false, index: candidates.length, total: candidates.length, current: null });
    toast.success(`Tested ${candidates.length}: ${succeeded} connected, ${failed} failed`);
    await fetchProviders();
  };

  const ProviderIcon = ({ providerKey }: { providerKey: string }) => {
    const icons: Record<string, React.ElementType> = {
      anthropic: ShieldCheck,
      google_gemini: ShieldCheck,
      xai_grok: ShieldCheck,
      ollama: ShieldCheck,
      openai: ShieldCheck,
    };
    const Icon = icons[providerKey] || ShieldCheck;
    return <Icon className="h-4 w-4" />;
  };

  if (loading && providers.length === 0) {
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
          <h1 className="text-3xl font-semibold tracking-tight">AI Providers</h1>
          <p className="text-muted-foreground">
            Configure and manage AI model providers for your platform.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            disabled={scope !== PLATFORM_SCOPE || scopeLocked}
            title="Providers are managed globally"
            onClick={() => setShowForm(!showForm)}
            className="flex items-center gap-2"
          >
            {showForm ? <StopCircle className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? "Cancel" : "Add Provider"}
          </Button>
          <Button
            variant="outline"
            onClick={fetchProviders}
            className="flex items-center gap-2"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-end justify-between gap-3 py-4">
          <div className="min-w-[240px] space-y-1.5">
            <p className="text-sm font-medium">Credential scope</p>
            <Select
              value={scope}
              disabled={scopeLocked}
              onValueChange={chooseScope}
            >
              <SelectTrigger className="w-full max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PLATFORM_SCOPE}>Global (all companies)</SelectItem>
                {companies.map((company) => (
                  <SelectItem key={company.id} value={company.id}>
                    {company.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              A company key overrides the global key only for that company; inherited keys are
              tested with the effective configuration.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {testAll && (
              <span className="text-xs text-muted-foreground">
                {testAll.running
                  ? `Testing ${testAll.index + 1}/${testAll.total}${testAll.current ? `: ${testAll.current}` : "…"}`
                  : `Last run: ${testAll.total} tested`}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={testAllProviders}
              disabled={scopeLocked}
              title="Test every enabled, configured provider in this scope"
            >
              <Play className={testAll?.running ? "mr-2 h-4 w-4 animate-pulse" : "mr-2 h-4 w-4"} />
              Test All Configured Integrations
            </Button>
            <Button variant="outline" size="sm" onClick={fetchProviders}>
              <RefreshCw className="mr-2 h-4 w-4" /> Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="mb-6">
        <IntegrationHealthSummary
          statuses={providers.map((provider) =>
            !provider.enabled
              ? "DISABLED"
              : provider.testResult
                ? (provider.testResult.status as ConnectionStatus)
                : provider.credentialSource !== "none"
                  ? "CONFIGURED"
                  : "NOT_CONFIGURED"
          )}
          lastCheckedAt={
            providers
              .map((provider) => provider.testResult?.testedAt)
              .filter((value): value is string => Boolean(value))
              .sort()
              .pop() ?? null
          }
        />
      </div>

      <div className="mb-6">
        <OllamaWorkerCard key={scope} scope={scope} companies={companies} onSelect={chooseScope} />
      </div>

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="text-sm text-muted-foreground">
            Manage encrypted keys for every provider, globally and per company, on the LLM Keys page.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => (window.location.href = `/admin/ai-credentials?tenantId=${encodeURIComponent(scope)}`)}
          >
            <Key className="mr-2 h-4 w-4" /> Manage LLM Keys
          </Button>
        </CardContent>
      </Card>

      {showForm && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Add AI Provider</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreate}>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Provider</Label>
                  <Input
                    value={newProvider.providerKey}
                    onChange={(e) =>
                      setNewProvider({ ...newProvider, providerKey: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Display Name</Label>
                  <Input
                    placeholder="e.g. Anthropic Claude"
                    value={newProvider.displayName}
                    onChange={(e) =>
                      setNewProvider({ ...newProvider, displayName: e.target.value })
                    }
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    type="submit"
                    disabled={creating}
                  >
                    {creating ? "Adding..." : "Add"}
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={newProvider.enabled}
                  onChange={(e) =>
                    setNewProvider({ ...newProvider, enabled: e.target.checked })
                  }
                  className="rounded border-input bg-background text-primary focus:ring-ring h-4 w-4 shrink-0"
                />
                <label className="text-sm text-muted-foreground">
                  Enabled by default
                </label>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        {providers.map((provider) => {
          const info = PROVIDER_INFO[provider.providerKey] || {
            description: "AI provider integration",
            icon: "ShieldCheck",
          };
          const hasCredential = provider.credentialSource !== "none";
          const displayStatus: ConnectionStatus = !provider.enabled
            ? "DISABLED"
            : provider.testResult
              ? (provider.testResult.status as ConnectionStatus)
              : hasCredential
                ? "CONFIGURED"
                : "NOT_CONFIGURED";
          return (
            <Card key={provider.id} className="flex flex-col">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="flex items-center gap-2">
                  <ProviderIcon providerKey={provider.providerKey} />
                  <span className="font-semibold">{provider.displayName}</span>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <Badge
                    variant={provider.enabled ? "secondary" : "outline"}
                    className={cn(
                      provider.enabled ? "bg-emerald/10 text-emerald" : "bg-muted/50 text-muted-foreground"
                    )}
                  >
                    {provider.enabled ? "Active" : "Inactive"}
                  </Badge>
                  <IntegrationStatusBadge status={displayStatus} />
                </div>
              </CardHeader>
              <CardContent className="pt-0 space-y-4">
                <p className="text-sm text-muted-foreground">
                  {info.description}
                </p>
                <Separator />

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">API Credential</span>
                    <Badge variant="outline">
                      {provider.credentialSource === "company"
                        ? "Company"
                        : provider.credentialSource === "platform"
                          ? "Global"
                          : provider.credentialSource === "environment"
                            ? "Environment"
                            : "Not set"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Models</span>
                    <span className="font-medium">
                      {provider.models.length}
                    </span>
                  </div>
                </div>

                {showKeyForm[provider.id] ? (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                    <Label className="text-xs">API key for {provider.displayName}</Label>
                    <Input
                      type="password"
                      value={keyInputs[provider.id] ?? ""}
                      onChange={(e) => setKeyInputs((prev) => ({ ...prev, [provider.id]: e.target.value }))}
                      placeholder="Paste API key…"
                      className="h-8 text-xs"
                      onKeyDown={(e) => { if (e.key === "Enter") handleSetKey(provider.id); }}
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => handleSetKey(provider.id)}
                        disabled={scopeLocked}
                      >
                        {settingKey === provider.id ? "Saving…" : "Save key"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowKeyForm((prev) => ({ ...prev, [provider.id]: false }))}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => setShowKeyForm((prev) => ({ ...prev, [provider.id]: true }))}
                  >
                    <Key className="h-3 w-3 mr-1" />
                    {hasCredential ? "Update key" : "Set key"}
                  </Button>
                )}

                <Separator />

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={scope !== PLATFORM_SCOPE || scopeLocked}
                    title="Provider availability is managed globally"
                    onClick={() => handleToggle(provider.id, provider.enabled)}
                  >
                    {provider.enabled ? "Disable" : "Enable"}
                  </Button>
                  {provider.providerKey === "ollama" ? (
                    <Button size="sm" variant="outline" asChild title="Test Ollama through the local worker">
                      <a href="#ollama-worker">
                        <Play className="h-3 w-3 mr-1" />
                        Test via worker
                      </a>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleTestConnection(provider.id)}
                      disabled={scopeLocked || !provider.enabled || !hasCredential}
                      title={
                        !provider.enabled
                          ? "Enable the provider first"
                          : !hasCredential
                            ? "Save a credential for this scope first"
                            : "One minimal real inference call"
                      }
                    >
                      <Play className="h-3 w-3 mr-1" />
                      Test
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={scope !== PLATFORM_SCOPE || scopeLocked}
                    title="Providers are managed globally"
                    onClick={() => handleDelete(provider.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
                <IntegrationTestDetails
                  result={
                    provider.testResult
                      ? {
                          status: provider.testResult.status,
                          httpStatus: provider.testResult.httpStatus,
                          message:
                            provider.testResult.error ??
                            "Live provider response received (no mock output).",
                          latencyMs: provider.testResult.latencyMs ?? undefined,
                          testedAt: provider.testResult.testedAt,
                        }
                      : null
                  }
                  lastTestAt={provider.testResult?.testedAt ?? null}
                  lastSuccessAt={
                    provider.testResult?.success ? provider.testResult.testedAt : null
                  }
                />
                {provider.modelTestResults.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground">Model checks</p>
                    {provider.modelTestResults.map((check) => (
                      <div
                        key={check.modelKey ?? check.testedAt}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate">{check.modelKey ?? "model"}</span>
                        <IntegrationStatusBadge status={check.status as ConnectionStatus} />
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {providers.length === 0 && (
        <Card className="mt-6">
          <CardContent className="text-center py-12 text-muted-foreground">
            <ShieldCheck className="h-10 w-10 mx-auto mb-4 opacity-50" />
            <h3 className="text-sm font-medium">No providers configured</h3>
            <p className="text-xs mt-1">
              Add your first AI provider to enable AI features.
            </p>
          </CardContent>
        </Card>
      )}
      <PublicChat />
    </div>
  );
}
