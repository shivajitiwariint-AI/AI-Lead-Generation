"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Copy, Loader2, MessageCircle, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

interface WhatsAppSettings {
  configured: boolean;
  enabled: boolean;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  hasAccessToken: boolean;
  hasAppSecret: boolean;
  hasVerifyToken: boolean;
}

const emptySettings: WhatsAppSettings = {
  configured: false,
  enabled: false,
  phoneNumberId: null,
  businessAccountId: null,
  hasAccessToken: false,
  hasAppSecret: false,
  hasVerifyToken: false,
};

export function WhatsAppCard() {
  const [settings, setSettings] = useState<WhatsAppSettings>(emptySettings);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    phoneNumberId: "",
    businessAccountId: "",
    accessToken: "",
    appSecret: "",
    verifyToken: "",
    enabled: true,
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/admin/whatsapp", { cache: "no-store" });
      if (res.status === 403 || res.status === 401) {
        setForbidden(true);
        return;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not load WhatsApp settings");
      const data: WhatsAppSettings = json.data ?? emptySettings;
      setSettings(data);
      setWebhookUrl(json.webhookUrl ?? "");
      setForm((prev) => ({
        ...prev,
        phoneNumberId: data.phoneNumberId ?? "",
        businessAccountId: data.businessAccountId ?? "",
        enabled: data.configured ? data.enabled : true,
      }));
    } catch (err: any) {
      toast.error(err?.message || "Could not load WhatsApp settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!form.phoneNumberId.trim()) {
      toast.error("Enter the WhatsApp phone number id");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/v1/admin/whatsapp", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumberId: form.phoneNumberId.trim(),
          businessAccountId: form.businessAccountId.trim() || null,
          accessToken: form.accessToken.trim() || undefined,
          appSecret: form.appSecret.trim() || undefined,
          verifyToken: form.verifyToken.trim() || undefined,
          enabled: form.enabled,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not save WhatsApp settings");
      setSettings(json.data ?? emptySettings);
      setForm((prev) => ({
        ...prev,
        accessToken: "",
        appSecret: "",
        verifyToken: "",
      }));
      toast.success("WhatsApp settings saved");
    } catch (err: any) {
      toast.error(err?.message || "Could not save WhatsApp settings");
    } finally {
      setSaving(false);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }

  if (forbidden) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldAlert className="h-4 w-4" /> Only workspace owners or admins can configure WhatsApp.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={settings.enabled ? "default" : "secondary"}>
          {settings.enabled ? "Enabled" : "Disabled"}
        </Badge>
        {settings.configured ? (
          <>
            <Badge variant="outline" className="gap-1">
              <CheckCircle2 className="h-3 w-3" /> Number {settings.phoneNumberId}
            </Badge>
            <Badge variant="outline">
              Access token {settings.hasAccessToken ? "saved" : "missing"}
            </Badge>
            <Badge variant="outline">App secret {settings.hasAppSecret ? "saved" : "missing"}</Badge>
            <Badge variant="outline">
              Verify token {settings.hasVerifyToken ? "saved" : "missing"}
            </Badge>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">Not configured for this workspace.</span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="wa-phone-id">Phone number id</Label>
          <Input
            id="wa-phone-id"
            value={form.phoneNumberId}
            placeholder="From Meta → WhatsApp → API setup"
            onChange={(e) => setForm((prev) => ({ ...prev, phoneNumberId: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-business-id">Business account id (optional)</Label>
          <Input
            id="wa-business-id"
            value={form.businessAccountId}
            onChange={(e) => setForm((prev) => ({ ...prev, businessAccountId: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-access-token">Access token</Label>
          <Input
            id="wa-access-token"
            type="password"
            autoComplete="new-password"
            value={form.accessToken}
            placeholder={settings.hasAccessToken ? "Saved — leave blank to keep" : "Permanent system-user token"}
            onChange={(e) => setForm((prev) => ({ ...prev, accessToken: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-app-secret">App secret</Label>
          <Input
            id="wa-app-secret"
            type="password"
            autoComplete="new-password"
            value={form.appSecret}
            placeholder={settings.hasAppSecret ? "Saved — leave blank to keep" : "Verifies webhook signatures"}
            onChange={(e) => setForm((prev) => ({ ...prev, appSecret: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-verify-token">Webhook verify token</Label>
          <Input
            id="wa-verify-token"
            type="password"
            autoComplete="new-password"
            value={form.verifyToken}
            placeholder={settings.hasVerifyToken ? "Saved — leave blank to keep" : "You choose this in Meta"}
            onChange={(e) => setForm((prev) => ({ ...prev, verifyToken: e.target.value }))}
          />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
          />
          Enabled for this workspace
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Replies enter the approval queue. Sending requires approval, consent (or a
          customer-initiated thread) and this configuration.
        </p>
        <Button size="sm" onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          Save WhatsApp settings
        </Button>
      </div>

      {webhookUrl && (
        <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
          <p className="font-medium">Webhook URL for Meta</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <code className="overflow-x-auto">{webhookUrl}</code>
            <Button size="sm" variant="ghost" onClick={() => copy(webhookUrl, "Webhook URL")}>
              <Copy className="h-3 w-3" />
            </Button>
          </div>
          <p className="mt-1 text-muted-foreground">
            Subscribe to the <code>messages</code> field. Inbound replies are matched to leads by
            phone number, classified, and stop the automated sequence.
          </p>
        </div>
      )}
    </div>
  );
}
