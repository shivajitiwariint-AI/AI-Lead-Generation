export function safeProviderError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const code = message.match(/HTTP (\d{3})\b/)?.[1];
  if (code)
    return (
      "HTTP " +
      code +
      (code === "403"
        ? " permission denied"
        : code === "401"
          ? " authentication failed"
          : code === "429"
            ? " rate or quota limit"
            : "")
    );
  return /abort|timeout/i.test(message) ? "request timed out" : "request failed";
}

export function discoveryOutcome(found: number, created: number, errors: string[]) {
  if (errors.some((e) => /cancelled/i.test(e))) return "cancelled";
  if (errors.length && created > 0) return "partial_success";
  if (errors.some((e) => /quota|429|limit reached/i.test(e))) return "quota_exhausted";
  if (errors.some((e) => /budget|free only/i.test(e))) return "budget_blocked";
  if (errors.some((e) => /401|403|permission denied|not approved/i.test(e))) return "permission_denied";
  if (errors.some((e) => /persistence failed|processing failed/i.test(e))) return "failed";
  if (errors.length) return "provider_unavailable";
  return found && created ? "completed" : "no_matches";
}
