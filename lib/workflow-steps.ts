import { humanizeCode } from "@/lib/humanize";

// Client-safe labels/helpers for AI workflow steps.
// Step ids come from lib/ai/orchestrator.ts (server-only) — never show the
// raw ids (e.g. "load_context") to users.

export interface WorkflowStepLike {
  step: string;
  status: string;
  detail?: string;
}

const STEP_LABELS: Record<string, string> = {
  load_context: "Setup",
  discover: "Finding new leads",
  research: "Research",
  qualify: "Qualifying leads",
  outreach: "Outreach emails",
  meetings: "Meetings",
  followups: "Follow-ups",
};

export function workflowStepLabel(step: string): string {
  return STEP_LABELS[step] ?? humanizeCode(step);
}

/** Steps worth showing to users — internal setup is noise in a banner. */
export function visibleWorkflowSteps<T extends WorkflowStepLike>(steps: T[] | undefined | null): T[] {
  if (!Array.isArray(steps)) return [];
  return steps.filter((s) => s.step !== "load_context");
}

/**
 * True when a completed run did no actual work: every metric is zero and
 * no stage failed (e.g. Ask AI on an empty workspace). Used instead of a
 * misleading "AI finished" success message.
 */
export function isNothingDone(
  status: string | undefined,
  metrics: Record<string, number> | undefined | null,
  steps: WorkflowStepLike[] | undefined | null
): boolean {
  if (status !== "completed") return false;
  if (Array.isArray(steps) && steps.some((s) => s.status === "failed")) return false;
  return Object.values(metrics ?? {}).every((v) => !v);
}

/** One-line, actionable hint for an empty run. */
export function nothingToDoHint(
  steps: WorkflowStepLike[] | undefined | null,
  leadCount?: number
): string {
  const hints: string[] = [];
  const discover = (steps ?? []).find((s) => s.step === "discover");
  if (discover?.detail?.includes("No countries configured")) {
    hints.push("set your target countries in Company profile");
  }
  if (leadCount === 0) {
    hints.push("import or add your first leads");
  }
  if (!hints.length) {
    return "No leads needed attention right now — the AI will pick up new leads automatically.";
  }
  const joined = hints.join(" and ");
  return `${joined[0].toUpperCase()}${joined.slice(1)}, then run the AI again.`;
}
