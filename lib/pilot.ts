/**
 * Controlled pilot configuration (Master Phase 8).
 *
 * Stored as tenant data in CompanyProfile.targetMarket.pilot, plus a
 * platform env kill-switch (PILOT_ENABLED). Pilot behaviour (daily
 * targets enforced as limits) activates only when BOTH are on.
 * Dry-run is the default: discovery → qualification → draft preparation
 * with sends/meetings/follow-up completion suppressed.
 */

export interface PilotDailyTargets {
  prospects: number;
  qualified: number;
  drafts: number;
  communications: number;
}

export interface PilotConfig {
  enabled: boolean;
  dryRun: boolean;
  categories: string[];
  dailyTargets: PilotDailyTargets;
}

export const PILOT_DEFAULT_CATEGORIES = [
  "Business website development",
  "Real Estate CRM",
  "Document AI",
  "IT outsourcing",
  "AI automation",
];

export const PILOT_DEFAULT_TARGETS: PilotDailyTargets = {
  prospects: 30,
  qualified: 15,
  drafts: 10,
  communications: 10,
};

export const DISABLED_PILOT: PilotConfig = {
  enabled: false,
  dryRun: true,
  categories: [...PILOT_DEFAULT_CATEGORIES],
  dailyTargets: { ...PILOT_DEFAULT_TARGETS },
};

function cleanTargets(raw: unknown): PilotDailyTargets {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (key: keyof PilotDailyTargets, fallback: number) => {
    const n = Number(r[key]);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  return {
    prospects: pick("prospects", PILOT_DEFAULT_TARGETS.prospects),
    qualified: pick("qualified", PILOT_DEFAULT_TARGETS.qualified),
    drafts: pick("drafts", PILOT_DEFAULT_TARGETS.drafts),
    communications: pick("communications", PILOT_DEFAULT_TARGETS.communications),
  };
}

function cleanCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...PILOT_DEFAULT_CATEGORIES];
  const out = raw
    .map((c) => (typeof c === "string" ? c.trim().slice(0, 100) : ""))
    .filter(Boolean);
  return out.length ? out : [...PILOT_DEFAULT_CATEGORIES];
}

/**
 * Resolve effective pilot config for a tenant profile.
 * enabled = tenant pilot.enabled === true AND env PILOT_ENABLED=true.
 * dryRun defaults to true (owner must explicitly set false to allow sends,
 * and Phase 6 approval/hash/cap gates still apply regardless).
 */
export function resolvePilotConfig(
  profile: { targetMarket?: unknown } | null | undefined,
  env: Record<string, string | undefined> = process.env
): PilotConfig {
  const target = (profile?.targetMarket ?? {}) as Record<string, any>;
  const raw = (target.pilot ?? {}) as Record<string, any>;
  const tenantEnabled = raw.enabled === true;
  const platformEnabled = (env.PILOT_ENABLED ?? "").trim().toLowerCase() === "true";
  return {
    enabled: tenantEnabled && platformEnabled,
    dryRun: raw.dryRun !== false,
    categories: cleanCategories(raw.categories),
    dailyTargets: cleanTargets(raw.dailyTargets),
  };
}

/** Remaining capacity today under a daily target (never negative). */
export function remainingCapacity(target: number, usedToday: number): number {
  return Math.max(0, Math.floor(target) - Math.max(0, Math.floor(usedToday)));
}

/** UTC start of the current day (pilot targets are per UTC day, like email cap). */
export function startOfUtcDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}
