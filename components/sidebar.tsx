"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { signOut } from "next-auth/react";
import { Link } from "@/components/link";
import { RobotMark } from "@/components/robot-mark";
import { cn } from "@/lib/utils";
import { isModuleAllowedForTenant } from "@/lib/module-access";
import {
  Sun,
  Moon,
  LayoutDashboard,
  Users,
  ChartPie,
  Settings,
  CalendarCheck,
  Shield,
  LayoutGrid,
  HelpCircle,
  LogOut,
  Cpu,
  BarChart3,
  FileText,
  Target,
  Clock,
  Building2,
  Search,
  Mail,
  Activity as ActivityIcon,
  Database,
  KeyRound,
  Video,
  Link2,
  CreditCard,
  Tags,
  Wallet,
  Repeat,
  Inbox,
  IndianRupee,
} from "lucide-react";

type NavItem = { title: string; href: string; icon: React.ElementType };

const navGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Sales",
    items: [
      { title: "Overview", href: "/dashboard", icon: LayoutDashboard },
      { title: "Leads", href: "/leads", icon: LayoutGrid },
      { title: "Campaigns", href: "/campaigns", icon: Target },
      { title: "Pipeline", href: "/pipeline", icon: ChartPie },
      { title: "Revenue", href: "/revenue", icon: IndianRupee },
      { title: "ICP Profiles", href: "/icps", icon: Target },
      { title: "Conversations", href: "/conversations", icon: HelpCircle },
      { title: "Meetings", href: "/meetings", icon: CalendarCheck },
      { title: "Follow-ups", href: "/follow-ups", icon: Clock },
    ],
  },
  {
    title: "AI Outreach",
    items: [
      { title: "Research", href: "/research", icon: Search },
      { title: "Social Signals", href: "/social-signals", icon: Video },
      { title: "Emails", href: "/emails", icon: Mail },
      { title: "Replies", href: "/emails/replies", icon: Inbox },
      { title: "Activity", href: "/activity", icon: ActivityIcon },
      { title: "Chatbots", href: "/chatbots", icon: LayoutGrid },
      { title: "Knowledge Base", href: "/knowledge-base", icon: FileText },
      { title: "Scoring Profiles", href: "/scoring-profiles", icon: Target },
    ],
  },
  {
    title: "Workspace",
    items: [
      { title: "Company", href: "/company", icon: Building2 },
      { title: "Team", href: "/team", icon: Users },
      { title: "Reports", href: "/reports", icon: BarChart3 },
      { title: "Integrations", href: "/integrations", icon: Shield },
      { title: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

const superAdminGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Platform",
    items: [
      { title: "Overview", href: "/dashboard", icon: LayoutDashboard },
      { title: "Companies", href: "/admin/companies", icon: Building2 },
      { title: "Plans & Pricing", href: "/admin/plans", icon: Tags },
      { title: "Subscriptions", href: "/admin/subscriptions", icon: Repeat },
      { title: "Payments", href: "/admin/payments", icon: CreditCard },
      { title: "Payment Gateway", href: "/admin/payment-gateway", icon: Wallet },
      { title: "AI Providers", href: "/ai-providers", icon: Cpu },
      { title: "LLM Keys", href: "/admin/ai-credentials", icon: KeyRound },
      { title: "AI Models", href: "/ai-models", icon: Cpu },
      { title: "AI Assignments", href: "/ai-assignments", icon: Target },
      { title: "AI Usage", href: "/ai-usage", icon: BarChart3 },
      { title: "Data Sources", href: "/admin/data-sources", icon: Database },
      { title: "Social Integrations", href: "/admin/social-campaigns", icon: Link2 },
    ],
  },
  {
    title: "Governance",
    items: [
      { title: "Industries", href: "/admin/industries", icon: Building2 },
      { title: "Public Docs", href: "/admin/public-docs", icon: FileText },
      { title: "Roles", href: "/admin/roles", icon: Shield },
      { title: "Audit Logs", href: "/audit-logs", icon: Shield },
      { title: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

export interface SidebarProps {
  className?: string;
  open?: boolean;
  onClose?: () => void;
  isSuperAdmin?: boolean;
  enabledModules?: string[] | null;
}

export function Sidebar({ className, open = false, onClose, isSuperAdmin = false, enabledModules = null }: SidebarProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const pathname = usePathname();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  const isDark = mounted && resolvedTheme === "dark";

  // Module access: Dashboard/Profile always visible. Unconfigured companies
  // (enabledModules null) get the limited default set — never all modules.
  // [] = explicitly disabled all. Super admin can enable more per company.
  const ALWAYS_VISIBLE = new Set(["/dashboard", "/profile"]);
  // Revenue is a pipeline view; tenants with pipeline access can read lead
  // deal values without needing the separate reports module.
  const MODULE_ALIASES: Record<string, string> = { revenue: "pipeline", icps: "company" };
  const moduleAllowed = (href: string) => {
    if (ALWAYS_VISIBLE.has(href)) return true;
    const segment = href.replace(/^\//, "").split("/")[0];
    const key = MODULE_ALIASES[segment] ?? segment;
    return isModuleAllowedForTenant(enabledModules, key);
  };

  const groups = (isSuperAdmin ? superAdminGroups : navGroups)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => (isSuperAdmin ? true : moduleAllowed(item.href))),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <>
      {/* Mobile backdrop */}
      <div
        aria-hidden
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-40 bg-black/50 transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />
      <aside
        className={cn(
          "panel-surface fixed left-0 top-0 z-50 flex h-dvh w-64 flex-col border-r border-border bg-card text-card-foreground transition-transform duration-200 ease-in-out",
          open ? "translate-x-0" : "-translate-x-full",
          "lg:translate-x-0",
          className
        )}
      >
        <div className="flex items-center justify-between h-16 px-6 shrink-0 border-b border-[hsl(var(--border))]">
          <Link href="/dashboard" className="flex items-center gap-2">
            <RobotMark />
            <span className="font-semibold text-lg tracking-tight">AI Lead Gen</span>
          </Link>
          <button
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className="p-1.5 rounded-md text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--accent))]/10 transition-colors"
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {mounted ? (
              isDark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )
            ) : (
              <span className="block h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
          {groups.map((group) => (
            <div key={group.title} className="mb-4 last:mb-0">
              <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={`${group.title}-${item.href}`}
                      href={item.href}
                      onClick={onClose}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-colors duration-150",
                        active
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "border-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.title}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-[hsl(var(--border))]">
          <button
            onClick={() => signOut({ callbackUrl: "/" })}
            className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--accent))]/10 hover:text-[hsl(var(--foreground))] transition-colors"
          >
            <LogOut className="h-5 w-5" />
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
