export const MODULE_KEYS = [
  "chatbot", "lead_extraction", "lead_qualification", "company_research",
  "complex_analysis", "email_drafting", "conversation_summary", "embeddings",
] as const;

// Callers order legacy duplicates newest first. Explicit platform rows always
// win over legacy NULL rows, even when a company overrides a different module.
export function effectiveAssignment<T extends { moduleKey: string; tenantId?: string | null }>(
  rows: T[], moduleKey: string, tenantId?: string | null
): T | undefined {
  const find = (scope: string | null) =>
    rows.find(row => row.moduleKey === moduleKey && (row.tenantId ?? null) === scope);
  return (tenantId ? find(tenantId) : undefined) ?? find("platform") ?? find(null);
}
