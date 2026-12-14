"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, CheckCircle2, CreditCard, KeyRound, Loader2, PlugZap, Save, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";

type Provider = "RAZORPAY" | "STRIPE";
type Mode = "TEST" | "LIVE";

interface GatewayConfig {
  provider: Provider;
  mode: Mode;
  enabled: boolean;
  keyId: string | null;
  keySecretConfigured: boolean;
  keySecretLastFour: string | null;
  webhookSecretConfigured: boolean;
  webhookSecretLastFour: string | null;
  manualPayPalEnabled: boolean;
  paypalLink: string | null;
  manualGooglePayEnabled: boolean;
  googlePayUpiId: string | null;
  manualPaymentNote: string | null;
  warnings: string[];
  updatedAt: string | null;
}

const PROVIDER_LABEL: Record<Provider, string> = {
  RAZORPAY: "Razorpay",
  STRIPE: "Stripe",
};

const KEY_HINT: Record<Provider, string> = {
  RAZORPAY: "rzp_test_xxxxxxxxxxxx or rzp_live_xxxxxxxxxxxx",
  STRIPE: "pk_test_... or pk_live_...",
};

const SECRET_HINT: Record<Provider, string> = {
  RAZORPAY: "Razorpay Key Secret",
  STRIPE: "Stripe Secret key (sk_...)",
};

interface FormState {
  provider: Provider;
  mode: Mode;
  enabled: boolean;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  clearKeySecret: boolean;
  clearWebhookSecret: boolean;
  manualPayPalEnabled: boolean;
  paypalLink: string;
  manualGooglePayEnabled: boolean;
  googlePayUpiId: string;
  manualPaymentNote: string;
}

const emptyForm: FormState = {
  provider: "RAZORPAY",
  mode: "TEST",
  enabled: false,
  keyId: "",
  keySecret: "",
  webhookSecret: "",
  clearKeySecret: false,
  clearWebhookSecret: false,
  manualPayPalEnabled: false,
  paypalLink: "",
  manualGooglePayEnabled: false,
  googlePayUpiId: "",
  manualPaymentNote: "",
};

export default function AdminPaymentGatewayPage() {
  const [config, setConfig] = useState<GatewayConfig | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const applyConfig = (next: GatewayConfig) => {
    setConfig(next);
    setForm({
      provider: next.provider,
      mode: next.mode,
      enabled: next.enabled,
      keyId: next.keyId ?? "",
      keySecret: "",
      webhookSecret: "",
      clearKeySecret: false,
      clearWebhookSecret: false,
      manualPayPalEnabled: next.manualPayPalEnabled,
      paypalLink: next.paypalLink ?? "",
      manualGooglePayEnabled: next.manualGooglePayEnabled,
      googlePayUpiId: next.googlePayUpiId ?? "",
      manualPaymentNote: next.manualPaymentNote ?? "",
    });
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/payment-gateway");
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not load gateway settings");
      applyConfig(body.data as GatewayConfig);
    } catch (error: any) {
      toast.error(error.message || "Could not load gateway settings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const providerChanged = Boolean(config && form.provider !== config.provider);
  const secretAvailable =
    Boolean(form.keySecret.trim()) ||
    Boolean(config?.keySecretConfigured && !providerChanged && !form.clearKeySecret);
  const webhookAvailable =
    Boolean(form.webhookSecret.trim()) ||
    Boolean(config?.webhookSecretConfigured && !providerChanged && !form.clearWebhookSecret);

  const ready = Boolean(form.keyId.trim()) && secretAvailable;

  const save = async () => {
    if (form.enabled && !form.keyId.trim()) {
      toast.error("Add the API key ID before enabling the gateway");
      return;
    }
    if (form.enabled && !secretAvailable) {
      toast.error("Add the API secret before enabling the gateway");
      return;
    }
    if (form.manualPayPalEnabled) {
      if (!form.paypalLink.trim()) {
        toast.error("Add a PayPal payment link before enabling PayPal");
        return;
      }
      if (!/^https?:\/\//i.test(form.paypalLink.trim())) {
        toast.error("The PayPal link must start with https://");
        return;
      }
    }
    if (form.manualGooglePayEnabled) {
      if (!form.googlePayUpiId.trim() || !form.googlePayUpiId.includes("@")) {
        toast.error("Enter a valid Google Pay UPI ID, e.g. business@okhdfcbank");
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/v1/admin/payment-gateway", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: form.provider,
          mode: form.mode,
          enabled: form.enabled,
          keyId: form.keyId.trim() || null,
          keySecret: form.keySecret.trim() || undefined,
          webhookSecret: form.webhookSecret.trim() || undefined,
          clearKeySecret: form.clearKeySecret,
          clearWebhookSecret: form.clearWebhookSecret,
          manualPayPalEnabled: form.manualPayPalEnabled,
          paypalLink: form.paypalLink.trim() || null,
          manualGooglePayEnabled: form.manualGooglePayEnabled,
          googlePayUpiId: form.googlePayUpiId.trim() || null,
          manualPaymentNote: form.manualPaymentNote.trim() || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Could not save gateway settings");
      applyConfig(body.data as GatewayConfig);
      toast.success(form.enabled ? "Payment gateway enabled" : "Payment gateway settings saved");
    } catch (error: any) {
      toast.error(error.message || "Could not save gateway settings");
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (providerChanged && !form.keySecret.trim()) {
      toast.error(`Enter the ${PROVIDER_LABEL[form.provider]} secret to test the new provider`);
      return;
    }
    if (!form.keyId.trim() || !secretAvailable) {
      toast.error("Enter the API key and secret first");
      return;
    }

    setTesting(true);
    try {
      const res = await fetch("/api/v1/admin/payment-gateway/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: form.provider,
          keyId: form.keyId.trim(),
          keySecret: form.keySecret.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message || "Connection test failed");
      toast.success(body?.data?.message || "Connection successful");
    } catch (error: any) {
      toast.error(error.message || "Connection test failed");
    } finally {
      setTesting(false);
    }
  };

  const statusCards = useMemo(
    () => [
      {
        label: "Gateway status",
        value: form.enabled ? "Enabled" : "Disabled",
        hint: form.enabled ? "Online payments are ON" : "Manual payments only",
      },
      {
        label: "Provider",
        value: PROVIDER_LABEL[form.provider],
        hint: form.mode === "LIVE" ? "Live mode" : "Test mode",
      },
      {
        label: "API secret",
        value: secretAvailable
          ? `Configured${config?.keySecretLastFour && !providerChanged ? ` ••••${config.keySecretLastFour}` : ""}`
          : "Not set",
        hint: secretAvailable ? "Encrypted at rest" : "Required to enable",
      },
      {
        label: "Webhook secret",
        value: webhookAvailable ? "Configured" : "Optional",
        hint: "For payment callbacks",
      },
    ],
    [form.enabled, form.provider, form.mode, secretAvailable, webhookAvailable, config, providerChanged]
  );

  return (
    <div className="w-full">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Payment Gateway</h1>
          <p className="mt-1 text-muted-foreground">
            Connect the platform payment provider, validate its API keys, and switch online payments on
            or off. Only super admins can change this.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={test} disabled={testing || saving || !ready}>
            {testing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="mr-2 h-4 w-4" />
            )}
            {testing ? "Testing…" : "Test connection"}
          </Button>
          <Button onClick={save} disabled={saving || testing}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {statusCards.map((card) => (
              <Card key={card.label}>
                <CardContent className="pt-6">
                  <p className="text-sm text-muted-foreground">{card.label}</p>
                  <p className="text-2xl font-semibold">{card.value}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {form.enabled && !ready && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-destructive" />
              <div>
                <p className="font-medium text-destructive">Gateway cannot be enabled yet</p>
                <p className="text-muted-foreground">
                  Add the API key ID and API secret, then save again.
                </p>
              </div>
            </div>
          )}

          {config?.warnings?.map((warning) => (
            <div
              key={warning}
              className="mb-6 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-500" />
              <p className="text-muted-foreground">{warning}</p>
            </div>
          ))}

          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-primary" /> Gateway configuration
              </CardTitle>
              <CardDescription>
                Keys are encrypted before they are stored and are never shown again after saving.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Provider</Label>
                  <Select
                    value={form.provider}
                    onValueChange={(value) =>
                      setForm((current) => ({
                        ...current,
                        provider: value as Provider,
                        keyId: "",
                        keySecret: "",
                        webhookSecret: "",
                        clearKeySecret: false,
                        clearWebhookSecret: false,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="RAZORPAY">Razorpay</SelectItem>
                      <SelectItem value="STRIPE">Stripe</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {form.provider === "RAZORPAY"
                      ? "Razorpay Dashboard → Account & Settings → API Keys."
                      : "Stripe Dashboard → Developers → API keys."}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Mode</Label>
                  <Select
                    value={form.mode}
                    onValueChange={(value) => setForm({ ...form, mode: value as Mode })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TEST">Test mode</SelectItem>
                      <SelectItem value="LIVE">Live mode</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Use test keys while validating; switch to live only when ready to collect money.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-4">
                <div>
                  <p className="font-medium">Enable online payments</p>
                  <p className="text-sm text-muted-foreground">
                    Turn this off to stop online checkout; super admins can still record payments manually.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={form.enabled ? "default" : "secondary"}>
                    {form.enabled ? "Enabled" : "Disabled"}
                  </Badge>
                  <Switch
                    checked={form.enabled}
                    onCheckedChange={(checked) => setForm({ ...form, enabled: checked })}
                    aria-label="Enable online payments"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="gateway-key-id">API key ID</Label>
                  <Input
                    id="gateway-key-id"
                    value={form.keyId}
                    onChange={(event) => setForm({ ...form, keyId: event.target.value })}
                    placeholder={KEY_HINT[form.provider]}
                    autoComplete="off"
                  />
                  <p className="text-xs text-muted-foreground">
                    This identifier is safe to display to the super admin.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="gateway-key-secret">API secret</Label>
                  <Input
                    id="gateway-key-secret"
                    type="password"
                    value={form.keySecret}
                    onChange={(event) => setForm({ ...form, keySecret: event.target.value })}
                    placeholder={
                      config?.keySecretConfigured && !providerChanged
                        ? `Saved ••••${config.keySecretLastFour ?? ""} — leave blank to keep`
                        : SECRET_HINT[form.provider]
                    }
                    autoComplete="new-password"
                  />
                  {config?.keySecretConfigured && !providerChanged ? (
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={form.clearKeySecret}
                        onChange={(event) =>
                          setForm({ ...form, clearKeySecret: event.target.checked })
                        }
                      />
                      Remove the saved API secret
                    </label>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Required before the gateway can be enabled.
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="gateway-webhook">Webhook secret (optional)</Label>
                <Input
                  id="gateway-webhook"
                  type="password"
                  value={form.webhookSecret}
                  onChange={(event) => setForm({ ...form, webhookSecret: event.target.value })}
                  placeholder={
                    config?.webhookSecretConfigured && !providerChanged
                      ? `Saved ••••${config.webhookSecretLastFour ?? ""} — leave blank to keep`
                      : "Used to verify payment callbacks"
                  }
                  autoComplete="new-password"
                />
                {config?.webhookSecretConfigured && !providerChanged && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={form.clearWebhookSecret}
                      onChange={(event) =>
                        setForm({ ...form, clearWebhookSecret: event.target.checked })
                      }
                    />
                    Remove the saved webhook secret
                  </label>
                )}
              </div>

              <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/20 p-4 text-sm">
                <ShieldCheck className="mt-0.5 h-4 w-4 flex-none text-primary" />
                <div className="text-muted-foreground">
                  <p className="font-medium text-foreground">Secrets stay server-side</p>
                  <p>
                    API secrets are encrypted with AES-256-GCM before storage. Only the last four
                    characters are ever returned, and every save or connection test is written to the
                    audit log.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={test} disabled={testing || saving || !ready}>
                  {testing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <PlugZap className="mr-2 h-4 w-4" />
                  )}
                  {testing ? "Testing…" : "Test connection"}
                </Button>
                <Button onClick={save} disabled={saving || testing}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : ready ? (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  ) : (
                    <KeyRound className="mr-2 h-4 w-4" />
                  )}
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="h-5 w-5 text-primary" /> Manual payments (no gateway)
              </CardTitle>
              <CardDescription>
                Collect money directly through PayPal or Google Pay when no gateway is connected.
                After the payment arrives, record it under Payments and mark it paid.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">PayPal</p>
                    <p className="text-sm text-muted-foreground">
                      Share a PayPal.me link or payment page with the customer.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={form.manualPayPalEnabled ? "default" : "secondary"}>
                      {form.manualPayPalEnabled ? "Enabled" : "Disabled"}
                    </Badge>
                    <Switch
                      checked={form.manualPayPalEnabled}
                      onCheckedChange={(checked) =>
                        setForm({ ...form, manualPayPalEnabled: checked })
                      }
                      aria-label="Enable manual PayPal payments"
                    />
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  <Label htmlFor="paypal-link">PayPal payment link</Label>
                  <Input
                    id="paypal-link"
                    value={form.paypalLink}
                    onChange={(event) => setForm({ ...form, paypalLink: event.target.value })}
                    placeholder="https://paypal.me/yourbusiness"
                  />
                  <p className="text-xs text-muted-foreground">
                    Required when PayPal is enabled. Use an https:// PayPal link.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">Google Pay</p>
                    <p className="text-sm text-muted-foreground">
                      Share a UPI ID that customers can pay to with Google Pay or any UPI app.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={form.manualGooglePayEnabled ? "default" : "secondary"}>
                      {form.manualGooglePayEnabled ? "Enabled" : "Disabled"}
                    </Badge>
                    <Switch
                      checked={form.manualGooglePayEnabled}
                      onCheckedChange={(checked) =>
                        setForm({ ...form, manualGooglePayEnabled: checked })
                      }
                      aria-label="Enable manual Google Pay payments"
                    />
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  <Label htmlFor="googlepay-upi">Google Pay UPI ID</Label>
                  <Input
                    id="googlepay-upi"
                    value={form.googlePayUpiId}
                    onChange={(event) => setForm({ ...form, googlePayUpiId: event.target.value })}
                    placeholder="business@okhdfcbank"
                    autoComplete="off"
                  />
                  <p className="text-xs text-muted-foreground">
                    Required when Google Pay is enabled. Always check the UPI ID before sharing it.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="manual-payment-note">Payment note (optional)</Label>
                <Textarea
                  id="manual-payment-note"
                  rows={2}
                  value={form.manualPaymentNote}
                  onChange={(event) =>
                    setForm({ ...form, manualPaymentNote: event.target.value })
                  }
                  placeholder="After paying, send the transaction ID to billing@yourcompany.com so we can activate your workspace."
                />
                <p className="text-xs text-muted-foreground">
                  These details stay inside the admin panel — they are not shown on the public site.
                </p>
              </div>

              <div className="flex justify-end">
                <Button onClick={save} disabled={saving || testing}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  {saving ? "Saving…" : "Save payment options"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
