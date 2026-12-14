"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, Bell, UserCircle, Menu } from "lucide-react";
import { Link } from "@/components/link";
import { cn } from "@/lib/utils";
import { humanizeRunSummary } from "@/lib/humanize";

export interface HeaderProps {
  className?: string;
  userName?: string;
  userEmail?: string | null;
  userRole?: string | null;
  onMenuClick?: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  COMPANY_OWNER: "Company Owner",
  COMPANY_ADMIN: "Company Admin",
  SALES_MANAGER: "Sales Manager",
  SALES_REPRESENTATIVE: "Sales Rep",
  READ_ONLY_ANALYST: "Read-only Analyst",
};

function roleLabel(role: string | null | undefined): string | null {
  if (!role) return null;
  if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  // Role names from the database are already human-readable.
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function Header({
  className,
  userName = "Account",
  userEmail = null,
  userRole = null,
  onMenuClick,
}: HeaderProps) {
  const router = useRouter();
  const [notifCount, setNotifCount] = React.useState(0);
  const [latest, setLatest] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;

    const load = async () => {
      // Don't poll while the tab is in the background — saves requests and DB load.
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/v1/agent/run?limit=3");
        if (!res.ok) return;
        const d = await res.json();
        const runs = (d.data ?? []) as Array<{
          status: string;
          summary?: string | null;
          finishedAt?: string | null;
          startedAt: string;
          trigger: string;
        }>;
        if (cancelled) return;
        const last = runs[0];
        if (last?.finishedAt) {
          const minutes = (Date.now() - new Date(last.finishedAt).getTime()) / 60000;
          setNotifCount(minutes < 120 ? 1 : 0);
          const cleaned = humanizeRunSummary(last.summary);
          setLatest(cleaned ? cleaned.slice(0, 120) : `${last.trigger} run ${last.status}`);
        } else if (last) {
          setNotifCount(1);
          setLatest(`${last.trigger} run ${last.status}`);
        }
      } catch {
        /* ignore */
      }
    };

    load();
    const id = setInterval(load, 30000);
    // Refresh as soon as the user comes back to the tab.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/leads?search=${encodeURIComponent(q)}` : "/leads");
  };

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-border bg-background/95 px-[var(--page-gutter)] backdrop-blur lg:left-64",
        className
      )}
    >
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuClick}
          className="lg:hidden -ml-1 flex h-10 w-10 items-center justify-center rounded-md text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--accent))]/10 transition-colors"
          aria-label="Open main menu"
          title="Open main menu"
        >
          <Menu className="h-5 w-5" />
          <span className="sr-only">Open main menu</span>
        </button>
        <form onSubmit={submitSearch} className="hidden md:block" role="search">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 w-64 appearance-none rounded-md border border-input bg-secondary pl-9 pr-3 text-sm outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:w-80 [&::-webkit-search-cancel-button]:appearance-none"
              placeholder="Search leads by name, email, company…"
              title="Search leads by name, email or company"
              aria-label="Search leads"
            />
          </div>
        </form>
      </div>

      <div className="relative flex items-center gap-3">
        <button
          className="relative p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-colors"
          aria-label="Notifications"
          title="Notifications: latest AI activity"
          onClick={() => setOpen((v) => !v)}
          onBlur={() => setTimeout(() => setOpen(false), 200)}
        >
          <Bell className="h-5 w-5" />
          <span className="sr-only">Notifications</span>
          {notifCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
              {notifCount}
            </span>
          )}
        </button>
        {open && (
          <div className="absolute right-0 top-12 w-[min(20rem,calc(100vw-2*var(--page-gutter)))] rounded-lg border border-border bg-popover p-3 shadow-lg">
            <p className="text-xs font-semibold text-muted-foreground">AI activity</p>
            {latest ? (
              <div className="mt-2 space-y-2">
                <p className="text-sm">{latest}</p>
                <a href="/activity" className="text-xs text-primary ">
                  Open Live Activity
                </a>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No AI runs yet. Run Ask AI.</p>
            )}
          </div>
        )}
        <Link
          href="/profile"
          title={userEmail ?? userName}
          className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-secondary px-3 py-1.5 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <UserCircle className="h-5 w-5 shrink-0" />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="max-w-[34ch] truncate text-sm">{userEmail ?? userName}</span>
            {roleLabel(userRole) && (
              <span className="text-[10px] font-normal uppercase tracking-wide text-muted-foreground">
                {roleLabel(userRole)}
              </span>
            )}
          </span>
        </Link>
      </div>
    </header>
  );
}
