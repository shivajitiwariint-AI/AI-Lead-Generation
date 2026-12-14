export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { assessDuplicate } from "@/lib/lead-dedupe";
import { planLeadMerge } from "@/lib/lead-merge";

const mergeSchema = z.object({
  primaryId: z.string().min(1),
  duplicateIds: z.array(z.string().min(1)).min(1).max(5),
  confirmConflicts: z.boolean().optional(),
});

class MergeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * Merge duplicate leads into a primary record (Advanced Discovery · V6).
 *
 * Tenant-scoped and transactional. Histories (sources, activities, tasks,
 * messages, follow-ups, meetings, consent, qualification, conversations) move
 * to the primary; pending outbound messages and follow-ups of the duplicates
 * are canceled first so a merge can never cause duplicate outreach. Conflicts
 * are returned for an explicit human decision - nothing is guessed.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write", activeSubscription:true });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`lead-merge:tenant:${ctx.tenantId}`, `lead-merge:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many merges - slow down." } },
      { status: 429 }
    );
  }

  const tenantId = ctx.tenantId;
  try {
    const data = mergeSchema.parse(await req.json());
    const duplicateIds = Array.from(new Set(data.duplicateIds));
    if (duplicateIds.includes(data.primaryId)) {
      throw new MergeError("The primary lead cannot also be a duplicate.");
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Tenant WHERE id=${tenantId} FOR UPDATE`;
      const primary = await tx.lead.findFirst({ where: { id: data.primaryId, tenantId } });
      if (!primary) throw new MergeError("Primary lead not found in this workspace.", 404);
      const duplicates = await tx.lead.findMany({
        where: { id: { in: duplicateIds }, tenantId },
      });
      if (duplicates.length !== duplicateIds.length) {
        throw new MergeError("Every duplicate lead must belong to this workspace.", 404);
      }

      if(duplicates.some(lead=>!assessDuplicate(primary,lead).isDuplicate || (lead.dataOrigin==="mock_demo")!==(primary.dataOrigin==="mock_demo")))
        throw new MergeError("Only matching records of the same real or demo origin may be merged.");
      const plan = planLeadMerge(primary, duplicates);
      if (plan.conflicts.length > 0 && !data.confirmConflicts) {
        throw new MergeError(
          `Resolve ${plan.conflicts.length} conflicting field(s) first: ${plan.conflicts
            .map((c) => c.field)
            .join(", ")}.`
        );
      }

      // 1. Stop anything that could still go out for the duplicates.
      const canceledFollowups = await tx.followupTask.updateMany({
        where: {
          tenantId,
          leadId: { in: duplicateIds },
          status: { in: ["pending", "draft_generated", "pending_approval", "approved"] },
        },
        data: { status: "canceled", outcome: "merged_into_primary" },
      });
      const canceledMessages = await tx.message.updateMany({
        where: {
          tenantId,
          leadId: { in: duplicateIds },
          direction: "outbound",
          status: { in: ["draft", "pending_review", "approved", "scheduled"] },
        },
        data: {
          status: "rejected",
          rejectedAt: new Date(),
          rejectionReason: "Lead merged into another record - sequence stopped",
        },
      });

      // 2. Move histories, resolving unique constraints per duplicate.
      const reassigned: Record<string, number> = {};
      for (const duplicateId of duplicateIds) {
        const campaignLinks = await tx.campaignLead.findMany({
          where: { tenantId, leadId: duplicateId },
        });
        for (const link of campaignLinks) {
          const exists = await tx.campaignLead.findFirst({
            where: { tenantId, campaignId: link.campaignId, leadId: data.primaryId },
          });
          if (exists) await tx.campaignLead.delete({ where: { id: link.id } });
          else await tx.campaignLead.update({ where: { id: link.id }, data: { leadId: data.primaryId } });
        }

        const requirementValues = await tx.leadRequirementValue.findMany({
          where: { tenantId, leadId: duplicateId },
        });
        for (const row of requirementValues) {
          const exists = await tx.leadRequirementValue.findFirst({
            where: {
              tenantId,
              leadId: data.primaryId,
              campaignId: row.campaignId,
              fieldKey: row.fieldKey,
            },
          });
          if (exists && JSON.stringify(exists.valueJson)!==JSON.stringify(row.valueJson)) throw new MergeError("Resolve conflicting campaign field values before merging.",409);
          if (exists) await tx.leadRequirementValue.delete({ where: { id: row.id } });
          else
            await tx.leadRequirementValue.update({
              where: { id: row.id },
              data: { leadId: data.primaryId },
            });
        }
      }

      const moved = [
        ["leadSource", tx.leadSource],
        ["leadActivity", tx.leadActivity],
        ["leadTask", tx.leadTask],
        ["followupTask", tx.followupTask],
        ["message", tx.message],
        ["meeting", tx.meeting],
        ["consentRecord", tx.consentRecord],
        ["leadQualificationResult", tx.leadQualificationResult],
      ] as const;
      for (const [name, delegate] of moved) {
        const updated = await (delegate as any).updateMany({
          where: { tenantId, leadId: { in: duplicateIds } },
          data: { leadId: data.primaryId },
        });
        reassigned[name] = updated.count;
      }
      const conversations = await tx.conversation.updateMany({
        where: { tenantId, leadId: { in: duplicateIds } },
        data: { leadId: data.primaryId },
      });
      reassigned.conversation = conversations.count;

      // 3. Apply merged values and remove the duplicate rows.
      const updatedPrimary = await tx.lead.update({
        where: { id: data.primaryId },
        data: {
          // A merged identity cannot inherit another contact's approval.
          ...(duplicates.some(l=>!l.consentMarketing || l.email!==primary.email || l.phone!==primary.phone)
            ? {consentMarketing:false,consentCapturedAt:null,consentMethod:null,verified:false,emailVerified:false,phoneVerified:false,verificationStatus:"needs_review",controlMode:"manual"}:{}),
          name: plan.fields.name as string,
          email: plan.fields.email as string | null,
          phone: plan.fields.phone as string | null,
          company: plan.fields.company as string | null,
          website: plan.fields.website as string | null,
          industry: plan.fields.industry as string | null,
          location: plan.fields.location as string | null,
          requirement: plan.fields.requirement as string | null,
          ownerId: plan.fields.ownerId as string | null,
          status: plan.fields.status as string,
          score: plan.fields.score as number,
          ...(plan.fields.dealValue !== null
            ? { dealValue: plan.fields.dealValue as number }
            : {}),
        },
      });
      await tx.lead.deleteMany({ where: { id: { in: duplicateIds }, tenantId } });

      return {
        primary: updatedPrimary,
        duplicateIds,
        conflicts: plan.conflicts,
        filledFromDuplicates: plan.filledFromDuplicates,
        reassigned,
        canceledFollowups: canceledFollowups.count,
        canceledMessages: canceledMessages.count,
      };
    });

    await recordLeadActivity({
      tenantId,
      leadId: data.primaryId,
      actorId: ctx.userId,
      activityType: "lead_merged",
      payload: {
        mergedLeadIds: result.duplicateIds,
        conflicts: result.conflicts.length,
        canceledFollowups: result.canceledFollowups,
        canceledMessages: result.canceledMessages,
        reassigned: result.reassigned,
      },
    });
    await recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.merged",
      category: "lead",
      targetType: "lead",
      targetId: data.primaryId,
      metadata: {
        mergedLeadIds: result.duplicateIds,
        conflictsConfirmed: result.conflicts.length > 0,
        canceledFollowups: result.canceledFollowups,
        canceledMessages: result.canceledMessages,
        reassigned: result.reassigned,
      },
    });

    return NextResponse.json({
      ok: true,
      primaryId: data.primaryId,
      mergedLeadIds: result.duplicateIds,
      conflicts: result.conflicts,
      filledFromDuplicates: result.filledFromDuplicates,
      reassigned: result.reassigned,
      canceledFollowups: result.canceledFollowups,
      canceledMessages: result.canceledMessages,
    });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    if (err instanceof MergeError) {
      return NextResponse.json(
        { error: { code: "MERGE_REJECTED", message: err.message } },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Merge failed. Review the records before retrying." } },
      { status: 500 }
    );
  }
}
