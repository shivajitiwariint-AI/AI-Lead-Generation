"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SmtpCard } from "@/components/smtp-card";
import { DataSourcesCard } from "@/components/data-sources-card";
import { AiCredentialsCard } from "@/components/ai-credentials-card";
import { WhatsAppCard } from "@/components/whatsapp-card";
import { Cpu, Mail, MessageCircle, Globe, Webhook, Bot, Plug, Database, KeyRound } from "lucide-react";
import Link from "next/link";

type PlannedIntegration = {
  name: string;
  description: string;
  category: string;
  icon: React.ReactNode;
  accent: string;
};

const PLANNED: PlannedIntegration[] = [
  {
    name: "Webhooks",
    description: "Push lead and conversation events to your own endpoints.",
    category: "Developer",
    icon: <Webhook className="h-5 w-5" />,
    accent: "bg-amber/10 text-amber",
  },
  {
    name: "Zapier",
    description: "Connect leads to 5,000+ apps without writing code.",
    category: "Automation",
    icon: <Bot className="h-5 w-5" />,
    accent: "bg-purple/10 text-purple",
  },
];

export default function IntegrationsPage() {
  const [configuredCount, setConfiguredCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const [dsRes, aiRes] = await Promise.all([
          fetch("/api/v1/data-sources", { cache: "no-store" }),
          fetch("/api/v1/ai-credentials", { cache: "no-store" }),
        ]);
        const dsData = (await dsRes.json()) as { data?: any[] };
        const aiData = (await aiRes.json()) as { statuses?: any[] };
        const dsConfigured = (dsData?.data ?? []).filter((s) => s.configured && s.enabled).length;
        const aiConfigured = (aiData?.statuses ?? []).filter((s) => s.configured && s.enabled).length;
        setConfiguredCount(dsConfigured + aiConfigured);
      } catch (e) {
        /* ignore errors */
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <div className="space-y-6">
      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">Integrations</h1>
              <p className="text-muted-foreground">
                Connect the tools your team already uses to capture and act on leads.
              </p>
            </div>
            <Badge variant="outline" className="gap-1">
              <Plug className="h-3 w-3" /> Email delivery is configurable
            </Badge>
          </div>

          {configuredCount === 0 && (
            <Card className="border-primary/30 bg-primary/5">
              <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-5 w-5 text-primary" />
                  <span className="text-sm font-semibold text-foreground">Quick start</span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  No integration keys are saved yet. Start with these three steps to enable real lead
                  discovery and email sending:
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Link
                    href="/admin/data-sources"
                    className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Database className="h-5 w-5 text-primary" />
                      <span className="font-medium">Data sources</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Add Google Places, Apollo, Hunter keys</p>
                  </Link>
                  <Link
                    href="/admin/ai-credentials"
                    className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <KeyRound className="h-5 w-5 text-primary" />
                      <span className="font-medium">LLM keys</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Add Anthropic, OpenAI, Groq keys</p>
                  </Link>
                  <Link
                    href="/integrations"
                    className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Mail className="h-5 w-5 text-primary" />
                      <span className="font-medium">Company SMTP</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Configure your mailbox for sending</p>
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}

          <SmtpCard />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageCircle className="h-4 w-4 text-muted-foreground" /> WhatsApp Business
              </CardTitle>
              <CardDescription>
                Receive WhatsApp replies and answer them through the approval queue. Real messages
                are sent only with your own Cloud API credentials.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WhatsAppCard />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="h-4 w-4 text-muted-foreground" /> Data source keys
              </CardTitle>
              <CardDescription>
                Override the global discovery and enrichment keys for this workspace. Companies without
                their own key inherit the global one.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DataSourcesCard />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-muted-foreground" /> LLM API keys
              </CardTitle>
              <CardDescription>
                Override the global LLM provider keys for this workspace. Companies without their own key
                inherit the global one.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <AiCredentialsCard />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Globe className="h-5 w-5" />
                </span>
                <Badge variant="secondary">Ready</Badge>
              </div>
              <CardTitle className="text-base">Website widget</CardTitle>
              <CardDescription>
                Embed the AI chatbot on your site with a single script tag and capture leads
                automatically.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between gap-3 pt-0">
              <span className="text-xs text-muted-foreground">Capture</span>
              <Button size="sm" asChild>
                <Link href="/chatbots">Get embed snippet</Link>
              </Button>
            </CardContent>
          </Card>

          <div>
            <h2 className="mb-1 text-lg font-semibold">Not available yet</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              These connectors are planned. Nothing here is silently switched on.
            </p>
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              {PLANNED.map((item) => (
                <Card key={item.name} className="flex flex-col opacity-90">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${item.accent}`}>
                        {item.icon}
                      </span>
                      <Badge variant="outline">Planned</Badge>
                    </div>
                    <CardTitle className="text-base">{item.name}</CardTitle>
                    <CardDescription>{item.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="mt-auto flex items-center justify-between gap-3 pt-0">
                    <span className="text-xs text-muted-foreground">{item.category}</span>
                    <Button size="sm" variant="outline" disabled>
                      Coming soon
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
