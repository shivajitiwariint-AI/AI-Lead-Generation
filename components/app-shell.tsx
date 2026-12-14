"use client";

import * as React from "react";
import { Sidebar } from "@/components/sidebar";
import { Header } from "@/components/header";
import { AiBackground } from "@/components/ai-background";

export function AppShell({
  children,
  userName,
  userEmail = null,
  userRole = null,
  isSuperAdmin = false,
  enabledModules = null,
}: {
  children: React.ReactNode;
  userName?: string;
  userEmail?: string | null;
  userRole?: string | null;
  isSuperAdmin?: boolean;
  enabledModules?: string[] | null;
}) {
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  return (
    <div className="relative flex min-h-screen bg-background">
      <AiBackground />
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} isSuperAdmin={isSuperAdmin} enabledModules={enabledModules} />
      <div className="relative z-10 flex-1 flex flex-col min-w-0 lg:pl-64">
        <Header
          userName={userName}
          userEmail={userEmail}
          userRole={userRole}
          onMenuClick={() => setSidebarOpen((v) => !v)}
        />
        <main className="workspace-content min-h-screen min-w-0 flex-1 px-[var(--page-gutter)] pb-8 pt-20 sm:pt-24">
          {children}
        </main>
      </div>
    </div>
  );
}
