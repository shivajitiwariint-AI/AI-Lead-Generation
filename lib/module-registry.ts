/**
 * Authoritative module registry.
 *
 * Module keys gate the sidebar, pages and API authorization. They must be
 * listed here to be configurable in Super Admin -> Companies -> Module access;
 * an unregistered key would silently fall back to the tenant default set.
 *
 * `DEFAULT_ENABLED_MODULES` (lib/module-access.ts) is the limited set a new
 * company gets when nothing is configured. Enabling a module never grants a
 * permission on its own - API guards check RBAC and subscription too.
 */

export interface RegisteredModule {
  key: string;
  label: string;
  description?: string;
}

export const REGISTERED_MODULES: RegisteredModule[] = [
  { key: "leads", label: "Leads" },
  { key: "pipeline", label: "Pipeline" },
  { key: "campaigns", label: "Campaigns" },
  { key: "icps", label: "ICP Profiles", description: "Ideal Customer Profiles and ICP-based intelligent business discovery." },
  { key: "conversations", label: "Conversations" },
  { key: "chatbots", label: "Chatbots" },
  { key: "knowledge-base", label: "Knowledge Base" },
  { key: "follow-ups", label: "Follow-ups" },
  { key: "reports", label: "Reports" },
  { key: "integrations", label: "Integrations" },
  { key: "team", label: "Team" },
  { key: "ai", label: "AI Management" },
  { key: "scoring-profiles", label: "Scoring Profiles" },
  { key: "company", label: "Company" },
  { key: "research", label: "Research" },
  { key: "emails", label: "Emails" },
  { key: "activity", label: "Activity" },
  { key: "settings", label: "Settings" },
];

export const REGISTERED_MODULE_KEYS: string[] = REGISTERED_MODULES.map((module) => module.key);

export function isRegisteredModule(key: string): boolean {
  return REGISTERED_MODULE_KEYS.includes(key);
}

export function registeredModule(key: string): RegisteredModule | null {
  return REGISTERED_MODULES.find((module) => module.key === key) ?? null;
}
