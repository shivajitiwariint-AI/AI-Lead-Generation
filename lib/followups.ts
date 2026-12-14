import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { emailHash, generateOutreachEmail } from "@/lib/ai/email";
import { isAutomationOutreachEligible } from "@/lib/lead-provenance";

/**
 * Follow-up execution lifecycle (Master Phase 9).
 *
 * pending (due) → draft_generated → pending_approval → approved → sent →
 * completed (outcome recorded) | failed | canceled (outcome recorded).
 * A follow-up NEVER completes without an email outcome or a recorded
 * stop reason. External communication happens only through the Phase 6
 * email lifecycle (pending_review draft → approve → dispatch checks).
 */

export interface FollowupGateInput {
  lead: {
    exists: boolean;
    controlMode?: string | null;
    status?: string | null;
    email?: string | null;
    dataOrigin?: string | null;
    verificationStatus?: string | null;
  } | null;
  suppressedReason: string | null;
  campaign: { exists: boolean; status?: string | null } | null;
}

export type FollowupDecision =
  | { action: "draft" }
  | { action: "cancel"; reason: string }
  | { action: "defer"; reason: string };

const TERMINAL_LEAD_STATUSES = new Set(["won", "lost", "disqualified", "unsubscribed"]);

/** Pure stop-condition evaluation, used by the executor and unit tests. */
export function decideFollowupDispatch(input: FollowupGateInput): FollowupDecision {
  const { lead, suppressedReason, campaign } = input;
  if (!lead?.exists) return { action: "cancel", reason: "lead_not_found" };
  if (lead.controlMode === "manual") return { action: "cancel", reason: "manual_takeover" };
  if (lead.status && TERMINAL_LEAD_STATUSES.has(lead.status)) {
    return { action: "cancel", reason: `lead_${lead.status}` };
  }
  if (lead.status === "replied") return { action: "cancel", reason: "lead_replied" };
  if (suppressedReason) {
    return {
      action: "cancel",
      reason: /unsubscribe/i.test(suppressedReason) ? "unsubscribed" : `suppressed:${suppressedReason}`,
    };
  }
  if (campaign) {
    if (!campaign.exists) return { action: "cancel", reason: "campaign_not_found" };
    if (campaign.status === "cancelled") return { action: "cancel", reason: "campaign_cancelled" };
    if (campaign.status !== "active") return { action: "defer", reason: "campaign_paused" };
  }
  if (!lead.email) return { action: "cancel", reason: "no_email" };
  if (!isAutomationOutreachEligible(lead)) return { action: "cancel", reason: "unverified_lead" };
  return { action: "draft" };
}

export interface FollowupDispatchResult {
  processed: boolean;
  status: string;
  outcome?: string;
  messageId?: string;
}

/**
 * Execute one due follow-up: claim (pending → draft_generated), evaluate
 * stop conditions, then either defer (campaign paused), cancel with a
 * recorded reason, or generate a follow-up draft for human approval.
 */
export async function executeFollowupDispatch(params: {
  tenantId: string;
  followupId: string;
  actorId?: string | null;
}): Promise<FollowupDispatchResult> {
  const { tenantId, followupId } = params;

  const task = await prisma.followupTask.findFirst({
    where: { id: followupId, tenantId },
  });
  if (!task) return { processed: false, status: "not_found" };
  if (task.status !== "pending") {
    return { processed: false, status: task.status, outcome: task.outcome ?? undefined };
  }

  const claimed = await prisma.followupTask.updateMany({
    where: { id: task.id, tenantId, status: "pending" },
    data: { status: "draft_generated" },
  });
  if (claimed.count === 0) return { processed: false, status: "draft_generated" };

  const lead = await prisma.lead.findFirst({ where: { id: task.leadId, tenantId } });
  const suppressed = lead?.email
    ? await prisma.suppressionEntry.findFirst({
        where: { tenantId, contactHash: emailHash(lead.email), channel: "email" },
        select: { reason: true },
      })
    : null;
  const campaign = task.campaignId
    ? await prisma.campaign.findFirst({
        where: { id: task.campaignId, tenantId },
        select: { status: true },
      })
    : null;

  const decision = decideFollowupDispatch({
    lead: lead
      ? {
          exists: true,
          controlMode: lead.controlMode,
          status: lead.status,
          email: lead.email,
          dataOrigin: lead.dataOrigin,
          verificationStatus: lead.verificationStatus,
        }
      : { exists: false },
    suppressedReason: suppressed?.reason ?? null,
    campaign: task.campaignId ? { exists: Boolean(campaign), status: campaign?.status ?? null } : null,
  });

  if (decision.action === "defer") {
    // Campaign paused: reschedule one hour out, stay pending (no draft).
    await prisma.followupTask.update({
      where: { id: task.id },
      data: { status: "pending", dueAt: new Date(Date.now() + 3600000) },
    });
    return { processed: false, status: "pending", outcome: decision.reason };
  }

  if (decision.action === "cancel") {
    await prisma.followupTask.update({
      where: { id: task.id },
      data: { status: "canceled", outcome: decision.reason },
    });
    if (lead) {
      await recordLeadActivity({
        tenantId,
        leadId: task.leadId,
        actorId: params.actorId ?? null,
        activityType: "followup_canceled",
        payload: { followupId: task.id, outcome: decision.reason },
      }).catch(() => {});
    }
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: "system",
      action: "followup.canceled",
      category: "lead",
      targetType: "followup_task",
      targetId: task.id,
      metadata: { outcome: decision.reason, leadId: task.leadId },
    }).catch(() => {});
    return { processed: true, status: "canceled", outcome: decision.reason };
  }

  try {
    const gen = await generateOutreachEmail({
      tenantId,
      leadId: task.leadId,
      purpose: "follow_up",
      actorId: params.actorId ?? null,
      actorType: "ai",
      followupTaskId: task.id,
    });
    await prisma.followupTask.update({
      where: { id: task.id },
      data: { status: "pending_approval", messageId: gen.messageId, outcome: null },
    });
    return { processed: true, status: "pending_approval", messageId: gen.messageId };
  } catch (err) {
    const reason = (err as Error).message.slice(0, 500);
    await prisma.followupTask.update({
      where: { id: task.id },
      data: { status: "failed", outcome: reason },
    });
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: "system",
      action: "followup.failed",
      category: "lead",
      targetType: "followup_task",
      targetId: task.id,
      metadata: { outcome: reason, leadId: task.leadId },
    }).catch(() => {});
    return { processed: true, status: "failed", outcome: reason };
  }
}
