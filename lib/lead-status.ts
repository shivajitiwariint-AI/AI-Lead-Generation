/**
 * Lead status vocabulary and transition rules (Master Phase 11).
 *
 * The vocabulary is shared by the API, pipeline UI and email/reply flows.
 * Transitions prevent accidental reopening of an won deal, re-contacting an
 * unsubscribed contact, or jumping a lost deal straight back to proposal.
 * Automation that writes `lead.status` internally follows the same lifecycle.
 */

export const LEAD_STATUS_OPTIONS = [
  { value: "new", label: "New", color: "bg-blue/10 text-blue" },
  { value: "unreviewed", label: "Unreviewed", color: "bg-amber/10 text-amber" },
  { value: "qualified", label: "Qualified", color: "bg-green/10 text-green" },
  { value: "contacted", label: "Contacted", color: "bg-purple/10 text-purple" },
  { value: "replied", label: "Replied", color: "bg-blue/10 text-blue" },
  { value: "meeting_scheduled", label: "Meeting Scheduled", color: "bg-indigo/10 text-indigo" },
  { value: "proposal", label: "Proposal", color: "bg-orange/10 text-orange" },
  { value: "nurture", label: "Nurture", color: "bg-indigo/10 text-indigo" },
  { value: "won", label: "Won", color: "bg-emerald/10 text-emerald" },
  { value: "lost", label: "Lost", color: "bg-red/10 text-red" },
  { value: "disqualified", label: "Disqualified", color: "bg-gray/10 text-gray" },
  { value: "unsubscribed", label: "Unsubscribed", color: "bg-gray/10 text-gray" },
] as const;

export type LeadStatus = (typeof LEAD_STATUS_OPTIONS)[number]["value"];

export const LEAD_STATUS_VALUES: LeadStatus[] = LEAD_STATUS_OPTIONS.map((s) => s.value);

/** Won, lost, disqualified and unsubscribed leave the active pipeline. */
export const CLOSED_LEAD_STATUSES: LeadStatus[] = [
  "won",
  "lost",
  "disqualified",
  "unsubscribed",
];

/** Lost/disqualified deals may be reopened into nurture or a call. */
const REOPEN_ALLOWED: Partial<Record<LeadStatus, LeadStatus[]>> = {
  lost: ["nurture", "contacted", "qualified"],
  disqualified: ["nurture", "contacted", "qualified"],
};

/** Terminal statuses cannot be changed from the normal lead editor. */
const TERMINAL: Partial<Record<LeadStatus, string>> = {
  won: "A won deal cannot be reopened. Record a refund through payment status or create a new opportunity.",
  unsubscribed: "This contact opted out. Unsubscribed is final for outreach.",
};

export function isKnownLeadStatus(value: string): value is LeadStatus {
  return (LEAD_STATUS_VALUES as string[]).includes(value);
}

export function leadStatusLabel(value: string): string {
  return (
    LEAD_STATUS_OPTIONS.find((s) => s.value === value)?.label ??
    value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export interface StatusTransitionCheck {
  allowed: boolean;
  reason?: string;
}

/**
 * Validate a manual status change. Unknown legacy statuses are allowed to
 * move into the known vocabulary; unknown destinations are rejected so the
 * dashboard and revenue reports always understand the value.
 */
export function validateLeadStatusTransition(
  from: string,
  to: string
): StatusTransitionCheck {
  if (!isKnownLeadStatus(to)) {
    return { allowed: false, reason: `Unknown lead status: ${to}` };
  }
  if (from === to) return { allowed: true };
  if (!isKnownLeadStatus(from)) return { allowed: true };

  const terminalReason = TERMINAL[from];
  if (terminalReason) return { allowed: false, reason: terminalReason };

  const reopen = REOPEN_ALLOWED[from];
  if (reopen && !reopen.includes(to)) {
    return {
      allowed: false,
      reason: `A ${leadStatusLabel(from).toLowerCase()} lead can only be reopened to ${reopen
        .map((s) => leadStatusLabel(s))
        .join(", ")}.`,
    };
  }

  return { allowed: true };
}

/** Statuses that are still being worked and count towards open pipeline. */
export function isOpenLeadStatus(status: string): boolean {
  return !(CLOSED_LEAD_STATUSES as string[]).includes(status);
}
