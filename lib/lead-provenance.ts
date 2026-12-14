import type { Prisma } from "@prisma/client";

/**
 * Lead provenance (Master Phase 3): where a lead came from and whether its
 * contact data has been verified. Production automation must only outreach
 * to genuinely sourced leads — never synthetic/demo or unknown-origin ones.
 */

export const DATA_ORIGINS = [
  "live_source", // official API / live discovery returned this business
  "manual", // entered by a workspace user
  "csv_import", // imported file
  "inbound_enquiry", // first-party form/chat submission by the prospect
  "webhook", // API-token ingest / signed webhook delivery
  "mock_demo", // synthetic demo/test record (never production)
  "unknown", // legacy record without provenance evidence
] as const;
export type DataOrigin = (typeof DATA_ORIGINS)[number];

export const VERIFICATION_STATUSES = [
  "unverified",
  "verified",
  "invalid",
  "needs_review",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Origins that may enter automated production outreach (subject to verification state). */
export const AUTOMATION_ELIGIBLE_ORIGINS: DataOrigin[] = [
  "live_source",
  "manual",
  "csv_import",
  "inbound_enquiry",
  "webhook",
];

export const AUTOMATION_EXCLUDED_ORIGINS: DataOrigin[] = ["mock_demo", "unknown"];

export const AUTOMATION_EXCLUDED_VERIFICATIONS: VerificationStatus[] = [
  // Unverified contact data never enters automated outreach: only a
  // verified contact (or an explicit human decision outside automation)
  // may be contacted.
  "unverified",
  "invalid",
  "needs_review",
];

/**
 * Prisma fragment for automated outreach/meeting stages. Mock/demo and
 * unknown-origin leads are excluded until a human verifies them (which
 * changes their origin/verification state), as are invalid/needs-review.
 */
export const automationOutreachWhere: Prisma.LeadWhereInput = {
  dataOrigin: { notIn: AUTOMATION_EXCLUDED_ORIGINS },
  verificationStatus: { notIn: AUTOMATION_EXCLUDED_VERIFICATIONS },
};

export interface ProvenanceFields {
  dataOrigin?: string | null;
  verificationStatus?: string | null;
}

/** True for synthetic demo records that must never enter production outreach. */
export function isMockOrigin(origin: string | null | undefined): boolean {
  return origin === "mock_demo";
}

/**
 * Whether a lead may receive automated (orchestrator/cron) outreach.
 * Manual, one-off actions by a human in the UI are not governed by this —
 * only automated production outreach is.
 */
export function isAutomationOutreachEligible(lead: ProvenanceFields): boolean {
  const origin = (lead.dataOrigin ?? "unknown") as DataOrigin;
  const verification = (lead.verificationStatus ?? "unverified") as VerificationStatus;
  if ((AUTOMATION_EXCLUDED_ORIGINS as string[]).includes(origin)) return false;
  if ((AUTOMATION_EXCLUDED_VERIFICATIONS as string[]).includes(verification)) return false;
  return (AUTOMATION_ELIGIBLE_ORIGINS as string[]).includes(origin);
}

export interface OutreachLeadState extends ProvenanceFields {
  status?: string | null;
}

export type OutreachBlockReason =
  | "suppressed"
  | "opted_out"
  | "consent_withdrawn"
  | "unverified"
  | null;

/**
 * Single delivery-time eligibility rule shared by dispatch paths.
 * Order matters: an explicit opt-out or suppression always wins, then a
 * withdrawn consent record, then provenance/verification.
 */
export function outreachBlockReason(
  lead: OutreachLeadState | null,
  flags: { suppressed?: boolean; consentDenied?: boolean } = {}
): OutreachBlockReason {
  if (!lead) return null;
  if (flags.suppressed) return "suppressed";
  if (lead.status === "unsubscribed") return "opted_out";
  if (flags.consentDenied) return "consent_withdrawn";
  if (!isAutomationOutreachEligible(lead)) return "unverified";
  return null;
}

export function outreachBlockMessage(reason: Exclude<OutreachBlockReason, null>): string {
  switch (reason) {
    case "suppressed":
      return "Recipient is on the suppression list - sending blocked.";
    case "opted_out":
      return "The lead has unsubscribed - sending blocked.";
    case "consent_withdrawn":
      return "The lead withdrew marketing consent - sending blocked.";
    case "unverified":
      return "Lead is not verified for outreach. Verify the lead before sending.";
  }
}

/**
 * Synthetic (AI-invented) discovery is a demo/test capability only. It
 * requires BOTH an explicit per-run opt-in (`criteria.syntheticDemo === true`)
 * AND the platform env switch `ALLOW_SYNTHETIC_DISCOVERY=true`. Absent
 * either, production discovery fails closed to an honest empty result.
 */
export function syntheticDiscoveryAllowed(
  criteria: Record<string, unknown> | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  const runOptIn = criteria?.syntheticDemo === true;
  const platformOptIn = (env.ALLOW_SYNTHETIC_DISCOVERY ?? "").trim().toLowerCase() === "true";
  return runOptIn && platformOptIn;
}

/**
 * Verification state for a research-discovered lead. Merely being returned
 * by an API is NOT verification: the status becomes "verified" only when a
 * live source produced the record AND an independent verifier confirmed at
 * least one contact channel (deliverable email or verified phone).
 */
export function deriveResearchVerification(input: {
  usedLive: boolean;
  synthetic: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
}): VerificationStatus {
  if (input.usedLive && !input.synthetic && (input.emailVerified || input.phoneVerified)) {
    return "verified";
  }
  return "unverified";
}

export function originForResearch(usedLive: boolean, synthetic: boolean): DataOrigin {
  return usedLive && !synthetic ? "live_source" : "mock_demo";
}
