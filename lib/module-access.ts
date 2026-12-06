// Default module allowlist for companies.
//
// A newly registered company gets ONLY these modules (plus Dashboard,
// which is always visible). Super admin can enable more per company in
// Admin → Companies → Module access.
//
// Tenants with enabledModules = null (registered before this default
// existed) are treated the same way everywhere — null means "not
// configured yet", i.e. the limited default set, NEVER all modules.

export const DEFAULT_ENABLED_MODULES: string[] = [
  "leads",
  "company",
  "pipeline",
  "emails",
  "activity",
];

export function isModuleAllowedForTenant(
  enabledModules: string[] | null | undefined,
  key: string
): boolean {
  if (!Array.isArray(enabledModules)) return DEFAULT_ENABLED_MODULES.includes(key);
  if (enabledModules.length === 0) return false;
  return enabledModules.includes(key) || enabledModules.includes("*");
}
