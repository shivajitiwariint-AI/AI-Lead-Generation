import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { generateText } from "@/lib/ai-gateway";
import { recordAudit, recordLeadActivity, type ActorType } from "@/lib/activity";
import { getRealEstateConfig, buildOutreachFragment } from "@/lib/ai/real-estate";
import { getSoftwareConfig, buildOutreachFragment as buildSoftwareOutreachFragment } from "@/lib/ai/software-outreach";
import type { OperatingMode } from "@prisma/client";
import {
  sendWithBounceTracking,
  parseGmailBounce,
  handleBounceWebhook,
  formatFromAddress,
  getSystemSmtpSettings,
  getCompanySmtpSettings,
} from "@/lib/smtp";
import { toNodemailerAttachments, toResendAttachments } from "@/lib/email-attachments";
import {
  emailContentHash,
  getDailyEmailCap,
  simulatedEmailAllowed,
  startOfUtcDay,
} from "@/lib/email-policy";
import {
  isAutomationOutreachEligible,
  outreachBlockMessage,
  outreachBlockReason,
} from "@/lib/lead-provenance";
import { resolvePilotConfig } from "@/lib/pilot";
import { withTenantCapacityLock, getTenantPlanLimits } from "@/lib/plan-limits";

/**
 * Requirement 6: full email lifecycle —
 * generate (AI) → review → edit → approve/reject → send.
 * The active operating mode (req 2) decides whether generation immediately
 * auto-approves (FULLY_AI_AUTOMATED), queues for review (AI_WITH_APPROVAL),
 * or stays a manual draft (FULLY_MANUAL).
 */

/** SHA-256 hash of a lower‑cased email address (used for suppression look‑ups). */
export function emailHash(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export interface GenerateEmailOptions {
  tenantId: string;
  leadId: string;
  purpose?: "intro" | "follow_up";
  actorId?: string | null;
  actorType?: ActorType;
  attachments?: Array<{ name: string; url: string }>;
  /** Master Phase 9: link the draft to its follow-up task lifecycle. */
  followupTaskId?: string;
}

export interface GeneratedEmail {
  messageId: string;
  status: string;
  approvalRequired: boolean;
  subject: string;
  body: string;
  mock: boolean;
  mode: OperatingMode;
}

function extractJsonField(raw: string, field: "subject" | "body"): string | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed[field] === "string") return parsed[field];
  } catch {
    /* fall through */
  }
  const re = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, "i");
  const m = raw.match(re);
  if (m) {
    try {
      return JSON.parse(`"${m[1]}"`);
    } catch {
      return m[1];
    }
  }
  if (field === "body" && raw.trim() && !raw.trim().startsWith("{")) return raw.trim();
  return null;
}

export async function generateOutreachEmail(
  opts: GenerateEmailOptions
): Promise<GeneratedEmail> {
  const { tenantId, leadId } = opts;
  const purpose = opts.purpose ?? "intro";

  const lead = await prisma.lead.findFirst({ where: { id: leadId, tenantId } });
  if (!lead) throw new Error("Lead not found");
  if (!lead.email) throw new Error("Lead has no email address");

  // Master Phase 6: suppressed recipients are never drafted for.
  const suppressedAtGeneration = await prisma.suppressionEntry.findFirst({
    where: { tenantId, contactHash: emailHash(lead.email), channel: "email" },
  });
  if (suppressedAtGeneration) {
    throw new Error(`Recipient is suppressed (${suppressedAtGeneration.reason}) — outreach blocked`);
  }

  // Automated generation (orchestrator) only drafts for provenance-eligible
  // leads. Manual UI drafting is allowed; dispatch re-checks eligibility.
  if (opts.actorType === "ai" && !isAutomationOutreachEligible(lead)) {
    throw new Error(
      `Lead is not verified for automated outreach (origin: ${lead.dataOrigin}, verification: ${lead.verificationStatus})`
    );
  }

  const [tenant, profile, latestQualification] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.companyProfile.findUnique({ where: { tenantId } }),
    prisma.leadQualificationResult.findFirst({
      where: { leadId, tenantId },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) throw new Error("Tenant not found");

  const mode = tenant.operatingMode;
  const objectives = Array.isArray((profile as any)?.salesObjectives)
    ? ((profile as any).salesObjectives as any[])
        .map((o) => o?.objective)
        .filter(Boolean)
        .join("; ")
    : "";
  const matched = Array.isArray((latestQualification as any)?.matchedOffers)
    ? ((latestQualification as any).matchedOffers as any[]).filter((m) => m?.score >= 30)
    : [];
  const offer = matched[0]?.offer ?? "our solution";
  const reConfig = getRealEstateConfig(profile as any);
  const swConfig = getSoftwareConfig(profile as any);
  const website = (profile as any)?.website ? String((profile as any).website).trim() : "";
  const attachments = (opts.attachments ?? []).filter((a) => a.name.trim() && a.url.trim());

  const prompt = [
    `leadName: ${lead.name}`,
    `company: ${lead.company ?? "their company"}`,
    `industry: ${lead.industry ?? "unknown"}`,
    `offer: ${offer}`,
    `objective: ${objectives || "help teams convert more enquiries"}`,
    `purpose: ${purpose === "follow_up" ? "friendly follow-up after no response" : "first outreach introduction"}`,
    `requirement: ${lead.requirement ?? "not provided"}`,
    `recipient: ${lead.email}`,
    website ? `companyWebsite: ${website} — always include this link and politely ask the lead to review it` : "",
    attachments.length ? `attachments: ${attachments.map((a) => `${a.name} (${a.url})`).join(", ")} — mention them by name` : "",
    ...buildOutreachFragment(reConfig),
    ...buildSoftwareOutreachFragment(swConfig),
  ].filter(Boolean).join("\n");

  const ai = await generateText({
    moduleKey: "email_drafting",
    tenantId,
    prompt,
    systemPrompt:
      'You write short, personal B2B sales emails. Respond with ONLY JSON: {"subject": string (max 60 chars), "body": string (plain text, 90-140 words, no placeholders like [Name])}.',
    maxTokens: 900,
    temperature: 0.6,
  });

  const subject =
    extractJsonField(ai.text, "subject") || `Quick idea for ${lead.company || lead.name}`;
  let body =
    extractJsonField(ai.text, "body") ||
    `Hi ${lead.name.split(" ")[0]},\n\nThanks for your interest. I'd love to learn more about what you're looking for and share how we can help.\n\nWould a short call this week work?\n\nBest regards,\nSales Team`;

  // Ensure the company website is always present with a review CTA.
  if (website && !body.includes(website)) {
    body += `\n\nHave a look at our work: ${website}\nPlease review the link and let me know if you'd like a walkthrough — happy to tailor next steps to your needs.`;
  }
  if (attachments.length && !attachments.every((a) => body.includes(a.name))) {
    body += `\n\nAttachments: ${attachments.map((a) => `${a.name} — ${a.url}`).join("\n")}`;
  }

  // Approval gate: NEVER auto-approve. Every email needs explicit client
  // approval (Approve → Send) so no email is sent without sign-off.
  const status = "pending_review";

  const message = await prisma.message.create({
    data: {
      tenantId,
      leadId,
      channel: "email",
      direction: "outbound",
      status,
      subject: subject.slice(0, 500),
      body,
      toAddress: lead.email,
      fromAddress: null,
      generatedBy: "ai",
      approvedBy: null,
      approvedAt: null,
      meta: {
        purpose,
        mock: ai.mock,
        requestId: ai.requestId,
        model: ai.modelId,
        matchedOffer: matched[0] ?? null,
        mode,
        website: website || null,
        followupTaskId: opts.followupTaskId ?? undefined,
        attachments: attachments.length ? attachments : undefined,
      },
    },
  });

  // AI + Human Approval mode: surface the draft in the approval queue
  if (status === "pending_review") {
    await prisma.approvalItem.create({
      data: {
        tenantId,
        itemType: "email",
        itemRefId: message.id,
        title: `Outreach email to ${lead.name}${lead.company ? ` (${lead.company})` : ""}`,
        summary: subject,
        payload: { messageId: message.id, leadId, to: lead.email, subject },
        status: "pending",
      },
    });
  }

  await Promise.all([
    recordLeadActivity({
      tenantId,
      leadId,
      actorId: opts.actorId ?? null,
      activityType: "email_generated",
      payload: { messageId: message.id, subject, status, mode, mock: ai.mock },
    }),
    recordAudit({
      tenantId,
      actorId: opts.actorId ?? null,
      actorType: "ai",
      action: "email.generated",
      category: "email",
      targetType: "message",
      targetId: message.id,
      metadata: {
        leadId,
        to: lead.email,
        subject,
        status,
        mode,
        mock: ai.mock,
        approvalRequired: status === "pending_review",
      },
    }),
  ]);

  return {
    messageId: message.id,
    status,
    approvalRequired: status === "pending_review",
    subject,
    body,
    mock: ai.mock,
    mode,
  };
}

async function decideApproval(params: {
  tenantId: string;
  messageId: string;
  actorId: string;
  decision: "approved" | "rejected";
  note?: string;
}) {
  const message = await prisma.message.findFirst({
    where: { id: params.messageId, tenantId: params.tenantId },
  });
  if (!message) throw new Error("Message not found");
  if (!["pending_review", "draft", "approved", "rejected"].includes(message.status)) {
    throw new Error(`Cannot ${params.decision} a message in status "${message.status}"`);
  }

  const metaObj = (message.meta as Record<string, unknown> | null) ?? {};
  // Master Phase 6: approval binds to the exact content hash. Any later
  // edit changes the hash and dispatch demands fresh approval.
  const contentHash = emailContentHash({
    toAddress: message.toAddress,
    subject: message.subject,
    body: message.body,
    attachments: metaObj.attachments,
  });
  const metaWithoutHash = Object.fromEntries(
    Object.entries(metaObj).filter(([k]) => k !== "contentHash")
  );

  const updated = await prisma.message.update({
    where: { id: message.id },
    data:
      params.decision === "approved"
        ? {
            status: "approved",
            approvedBy: params.actorId,
            approvedAt: new Date(),
            rejectedBy: null,
            rejectedAt: null,
            rejectionReason: null,
            meta: { ...metaObj, contentHash },
          }
        : {
            status: "rejected",
            rejectedBy: params.actorId,
            rejectedAt: new Date(),
            rejectionReason: params.note?.slice(0, 500) ?? null,
            approvedBy: null,
            approvedAt: null,
            meta: metaWithoutHash as any,
          },
  });

  // Master Phase 9: keep the linked follow-up task in sync with the decision.
  const followupTaskId = (message.meta as any)?.followupTaskId as string | undefined;
  if (followupTaskId) {
    if (params.decision === "approved") {
      await prisma.followupTask
        .updateMany({
          where: { id: followupTaskId, tenantId: params.tenantId, status: "pending_approval" },
          data: { status: "approved" },
        })
        .catch(() => {});
    } else {
      await prisma.followupTask
        .updateMany({
          where: { id: followupTaskId, tenantId: params.tenantId, status: "pending_approval" },
          data: { status: "canceled", outcome: "rejected_by_approver" },
        })
        .catch(() => {});
    }
  }

  // Settle any matching approval queue item
  await prisma.approvalItem.updateMany({
    where: {
      tenantId: params.tenantId,
      itemType: { in: ["email", "whatsapp"] },
      itemRefId: message.id,
      status: "pending",
    },
    data: {
      status: params.decision,
      decidedBy: params.actorId,
      decidedAt: new Date(),
      decisionNote: params.note?.slice(0, 500) ?? null,
    },
  });

  await Promise.all([
    message.leadId
      ? recordLeadActivity({
          tenantId: params.tenantId,
          leadId: message.leadId,
          actorId: params.actorId,
          activityType: params.decision === "approved" ? "email_approved" : "email_rejected",
          payload: { messageId: message.id, note: params.note ?? null },
        })
      : Promise.resolve(),
    recordAudit({
      tenantId: params.tenantId,
      actorId: params.actorId,
      actorType: "user",
      action: params.decision === "approved" ? "email.approved" : "email.rejected",
      category: "email",
      targetType: "message",
      targetId: message.id,
      metadata: { leadId: message.leadId, note: params.note ?? null },
    }),
  ]);

  return updated;
}

export const approveEmail = (p: { tenantId: string; messageId: string; actorId: string; note?: string }) =>
  decideApproval({ ...p, decision: "approved" });

export const rejectEmail = (p: { tenantId: string; messageId: string; actorId: string; note?: string }) =>
  decideApproval({ ...p, decision: "rejected" });

export interface SendEmailResult {
  sent: boolean;
  simulated: boolean;
  reason?: string;
  sentAt?: Date;
  status?: string;
  deliveryStatus?: string;
  configurationRequired?: boolean;
  dailyCapReached?: boolean;
  inProgress?: boolean;
  approvalInvalidated?: boolean;
  providerMessageId?: string;
}

/**
 * Send an approved email (Master Phase 6 enforcement).
 *
 * Gates at dispatch: approval bound to exact content (hash), verified
 * prospect provenance, suppression list, per-tenant daily cap, and an
 * atomic status claim (approved/failed → sending) so concurrent or
 * repeated sends cannot double-send. Provider priority: company SMTP →
 * system SMTP → Resend. Provider acceptance is recorded as
 * "provider_accepted" — never claimed as delivered until a delivery event
 * confirms it. Simulated delivery exists only when ALLOW_SIMULATED_EMAIL
 * explicitly enables demo mode; otherwise a missing provider yields a
 * configuration-required result and the message stays approved (queued).
 */
export async function sendEmail(params: {
  tenantId: string;
  messageId: string;
  actorId?: string | null;
  actorType?: ActorType;
}): Promise<SendEmailResult> {
  const { tenantId, messageId } = params;

  const message = await prisma.message.findFirst({
    where: { id: messageId, tenantId },
  });
  if (!message) throw new Error("Message not found");

  const metaObj = (message.meta as Record<string, any> | null) ?? {};

  // Idempotency: already-accepted/delivered/simulated messages never resend.
  if (["sent", "provider_accepted", "delivered"].includes(message.status)) {
    return {
      sent: true,
      simulated: Boolean(metaObj.simulated),
      sentAt: message.sentAt ?? undefined,
      status: message.status,
      deliveryStatus: metaObj.deliveryStatus ?? message.status,
      providerMessageId: metaObj.providerMessageId ?? undefined,
    };
  }
  if (message.status === "simulated") {
    return {
      sent: false,
      simulated: true,
      status: "simulated",
      reason: "Already recorded as a simulated (demo) send",
    };
  }
  if (message.status === "sending") {
    return { sent: false, simulated: false, status: "sending", inProgress: true, reason: "Send already in progress" };
  }
  if (message.status !== "approved" && message.status !== "failed") {
    throw new Error(`Email must be approved before sending (current: ${message.status})`);
  }
  if (!message.toAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.toAddress)) {
    throw new Error("Missing or invalid recipient address");
  }

  // Verified prospect: linked leads must be eligible at dispatch time.
  if (message.leadId) {
    const lead = await prisma.lead.findFirst({
      where: { id: message.leadId, tenantId },
      select: { id: true, dataOrigin: true, verificationStatus: true, status: true },
    });
    if (lead) {
      // "Applicable consent": an explicit denial/withdrawal blocks delivery.
      const deniedConsent = await prisma.consentRecord.findFirst({
        where: {
          tenantId,
          leadId: lead.id,
          purpose: "marketing",
          status: { in: ["denied", "withdrawn"] },
        },
        select: { id: true },
      });
      const blockReason = outreachBlockReason(lead, {
        consentDenied: Boolean(deniedConsent),
      });
      if (blockReason) {
        const action =
          blockReason === "opted_out"
            ? "email.blocked_opted_out"
            : blockReason === "consent_withdrawn"
              ? "email.blocked_consent"
              : "email.blocked_unverified";
        await recordAudit({
          tenantId,
          actorId: params.actorId ?? null,
          actorType: params.actorType ?? "system",
          action,
          category: "security",
          targetType: "message",
          targetId: messageId,
          metadata: {
            to: message.toAddress,
            dataOrigin: lead.dataOrigin,
            verificationStatus: lead.verificationStatus,
            leadStatus: lead.status,
            reason: blockReason,
          },
        });
        return {
          sent: false,
          simulated: false,
          status: message.status,
          reason: outreachBlockMessage(blockReason),
        };
      }
    }
  }

  // Approval bound to exact content: edited-after-approval blocks dispatch.
  const currentHash = emailContentHash({
    toAddress: message.toAddress,
    subject: message.subject,
    body: message.body,
    attachments: metaObj.attachments,
  });
  if (metaObj.contentHash && metaObj.contentHash !== currentHash) {
    const { contentHash: _drop, ...metaRest } = metaObj;
    await prisma.message.update({
      where: { id: message.id },
      data: {
        status: "pending_review",
        approvedBy: null,
        approvedAt: null,
        meta: { ...metaRest, approvalInvalidatedAt: new Date().toISOString() },
      },
    });
    await prisma.approvalItem.create({
      data: {
        tenantId,
        itemType: "email",
        itemRefId: message.id,
        title: `Re-approval needed: email to ${message.toAddress}`,
        summary: message.subject ?? "",
        payload: { messageId: message.id, leadId: message.leadId, to: message.toAddress, subject: message.subject },
        status: "pending",
      },
    });
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: params.actorType ?? "system",
      action: "email.approval_invalidated",
      category: "security",
      targetType: "message",
      targetId: messageId,
      metadata: { to: message.toAddress, reason: "content changed after approval" },
    });
    return {
      sent: false,
      simulated: false,
      status: "pending_review",
      approvalInvalidated: true,
      reason: "Email content changed after approval — reapproval required before sending.",
    };
  }
  if (!metaObj.contentHash) {
    // Legacy approval predating hash binding: bind now at first dispatch.
    await prisma.message.update({
      where: { id: message.id },
      data: { meta: { ...metaObj, contentHash: currentHash } },
    });
    metaObj.contentHash = currentHash;
  }

  // Suppression check (security/compliance, req 11 surface)
  const suppressed = await prisma.suppressionEntry.findFirst({
    where: { tenantId, contactHash: emailHash(message.toAddress), channel: "email" },
  });
  if (suppressed) {
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: params.actorType ?? "system",
      action: "email.blocked_suppressed",
      category: "security",
      targetType: "message",
      targetId: messageId,
      metadata: { to: message.toAddress, reason: suppressed.reason },
    });
    return { sent: false, simulated: false, reason: `Recipient suppressed: ${suppressed.reason}` };
  }

  // Daily cap + atomic claim (concurrency-safe per tenant). The claim turns
  // approved/failed → sending exactly once; concurrent/duplicate sends see
  // status "sending" and return inProgress instead of double-sending.
  // Daily cap precedence: pilot communications target (pilot on) → plan
  // emailDaily limit → env cap (default 10).
  const pilotProfile = await prisma.companyProfile.findUnique({ where: { tenantId } });
  const pilot = resolvePilotConfig(pilotProfile);
  const planLimits = pilot.enabled ? null : await getTenantPlanLimits(tenantId).catch(() => null);
  const dailyCap = pilot.enabled
    ? pilot.dailyTargets.communications
    : planLimits?.emailDaily ?? getDailyEmailCap();
  const dayStart = startOfUtcDay(new Date());
  const attemptsSoFar = typeof metaObj.sendAttempts === "number" ? metaObj.sendAttempts : 0;
  const claim = await withTenantCapacityLock(tenantId, async (tx) => {
    const todaysCount = await tx.message.count({
      where: {
        tenantId,
        channel: "email",
        OR: [
          { sentAt: { gte: dayStart }, status: { in: ["provider_accepted", "delivered", "sent"] } },
          { status: "sending", updatedAt: { gte: dayStart } },
        ],
      },
    });
    if (todaysCount >= dailyCap) {
      return { claimed: false, capReached: true, todaysCount };
    }
    const upd = await tx.message.updateMany({
      where: { id: message.id, tenantId, status: { in: ["approved", "failed"] } },
      data: {
        status: "sending",
        meta: {
          ...metaObj,
          sendAttempts: attemptsSoFar + 1,
          claimedAt: new Date().toISOString(),
        },
      },
    });
    return { claimed: upd.count === 1, capReached: false, todaysCount };
  });

  if (claim.capReached) {
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: params.actorType ?? "system",
      action: "email.blocked_daily_cap",
      category: "security",
      targetType: "message",
      targetId: messageId,
      metadata: { to: message.toAddress, todaysCount: claim.todaysCount, dailyCap },
    });
    return {
      sent: false,
      simulated: false,
      status: message.status === "failed" ? "failed" : "approved",
      dailyCapReached: true,
      reason: `Daily email limit reached for this workspace (${dailyCap} approved sends/day). Try again tomorrow.`,
    };
  }
  if (!claim.claimed) {
    return { sent: false, simulated: false, status: "sending", inProgress: true, reason: "Send already in progress" };
  }

  // Provider chain: company SMTP → system SMTP → Resend. No simulated
  // fallback in production — see finalize below.
  let sent = false;
  let simulated = false;
  let providerUsed: string | null = null;
  let providerMessageId: string | undefined;
  let hardBounceReason: string | null = null;
  const providerErrors: string[] = [];
  let fromAddress = message.fromAddress;
  const storedAttachments = (message.meta as any)?.attachments;
  const fileAttachments = toNodemailerAttachments(storedAttachments);
  const resendAttachments = toResendAttachments(storedAttachments);

  // 1) Per‑company SMTP config — send from the company's own mailbox.
  const smtpConfig = await prisma.smtpConfig.findUnique({ where: { tenantId } });
  const companySmtp = smtpConfig?.enabled
    ? await getCompanySmtpSettings(tenantId).catch(() => null)
    : null;
  if (companySmtp) {
    try {
      const result = await sendWithBounceTracking({
        to: message.toAddress,
        subject: message.subject || "(no subject)",
        text: message.body || "",
        tenantId,
        smtp: companySmtp,
        attachments: fileAttachments,
      });
      if (!result.success) {
        // Hard bounce – already stored in SuppressionEntry by sendWithBounceTracking
        hardBounceReason = result.bounceReason;
        providerUsed = "smtp";
        fromAddress = formatFromAddress(companySmtp.fromEmail, companySmtp.fromName);
      } else {
        simulated = false;
        providerUsed = "smtp";
        providerMessageId = result.messageId;
        fromAddress = formatFromAddress(companySmtp.fromEmail, companySmtp.fromName);
        sent = true;
      }
    } catch (err) {
      providerErrors.push(`Company SMTP: ${(err as Error).message}`);
      console.error("[email] SMTP failed:", (err as Error).message);
      // fall through to system Gmail fallback
    }
  }

  // 2) System Gmail SMTP (env fallback) — only when actually configured.
  const systemSmtp = getSystemSmtpSettings();
  if (!sent && !hardBounceReason && systemSmtp) {
    try {
      const result = await sendWithBounceTracking({
        to: message.toAddress,
        subject: message.subject || "(no subject)",
        text: message.body || "",
        tenantId,
        attachments: fileAttachments,
      });
      if (!result.success) {
        hardBounceReason = result.bounceReason;
        providerUsed = "smtp";
        fromAddress = formatFromAddress(
          systemSmtp.fromEmail,
          systemSmtp.fromName
        );
      } else {
        simulated = false;
        providerUsed = "smtp";
        providerMessageId = result.messageId;
        fromAddress = formatFromAddress(systemSmtp.fromEmail, systemSmtp.fromName);
        sent = true;
      }
    } catch (err) {
      providerErrors.push(`System SMTP: ${(err as Error).message}`);
      console.error("[email] system SMTP failed:", (err as Error).message);
      // fall through to Resend
    }
  }

  // 3) Resend API — acceptance recorded with the provider message id.
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!sent && !hardBounceReason && resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${resendKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: message.fromAddress || "AI Lead Gen <onboarding@resend.dev>",
          to: [message.toAddress],
          subject: message.subject || "(no subject)",
          html: (message.body || "").replace(/\n/g, "<br/>"),
          ...(resendAttachments.length ? { attachments: resendAttachments } : {}),
        }),
      });
      if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = (await res.json().catch(() => ({}))) as any;
      simulated = false;
      providerUsed = "resend";
      providerMessageId = data?.id ? String(data.id) : undefined;
      sent = true;
    } catch (err) {
      // Provider failure is NOT simulated success: recorded and finalized
      // as failed/configuration-required below.
      providerErrors.push(`Resend: ${(err as Error).message}`);
      console.error("[email] resend failed:", (err as Error).message);
    }
  }

  // ---- Finalize (Master Phase 6 honest states) ----
  const now = new Date();
  const baseMeta = {
    ...(message.meta as object ?? {}),
    contentHash: metaObj.contentHash,
    sendAttempts: attemptsSoFar + 1,
  };

  const sentMessage = message;
  async function finalize(
    status: string,
    metaPatch: Record<string, unknown>,
    activityType: string,
    auditAction: string,
    extra: Record<string, unknown> = {}
  ) {
    await prisma.message.update({
      where: { id: messageId },
      data: {
        status,
        sentAt: status === "provider_accepted" ? now : (sentMessage.sentAt ?? null),
        fromAddress,
        meta: { ...baseMeta, ...metaPatch },
      },
    });
    // Master Phase 9: mirror the outcome onto the linked follow-up task.
    const followupTaskId = (sentMessage.meta as any)?.followupTaskId as string | undefined;
    if (followupTaskId) {
      const followupData =
        status === "provider_accepted"
          ? { status: "sent", outcome: "sent" }
          : status === "bounced"
            ? { status: "failed", outcome: String((metaPatch as any).bounceReason ?? "bounced") }
            : status === "failed"
              ? { status: "failed", outcome: String((metaPatch as any).lastError ?? "send_failed") }
              : status === "approved"
                ? { status: "approved", outcome: null }
                : null;
      if (followupData) {
        await prisma.followupTask
          .updateMany({ where: { id: followupTaskId, tenantId }, data: followupData })
          .catch(() => {});
      }
    }
    if (sentMessage.leadId && status === "provider_accepted") {
      await prisma.lead.update({
        where: { id: sentMessage.leadId },
        data: { lastContactedAt: now, lastAiActionAt: now },
      }).catch(() => {});
    }
    if (sentMessage.leadId) {
      await recordLeadActivity({
        tenantId,
        leadId: sentMessage.leadId,
        actorId: params.actorId ?? null,
        activityType,
        payload: { messageId, to: sentMessage.toAddress, subject: sentMessage.subject, simulated, ...extra },
      }).catch(() => {});
    }
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: params.actorType ?? "ai",
      action: auditAction,
      category: "email",
      targetType: "message",
      targetId: messageId,
      metadata: { to: sentMessage.toAddress, subject: sentMessage.subject, leadId: sentMessage.leadId, simulated, ...extra },
    }).catch(() => {});
  }

  if (hardBounceReason) {
    await finalize(
      "bounced",
      { simulated: false, provider: providerUsed, bounceReason: hardBounceReason, deliveryStatus: "bounced" },
      "email_bounced",
      "email.bounced",
      { bounceReason: hardBounceReason }
    );
    return { sent: false, simulated: false, status: "bounced", deliveryStatus: "bounced", reason: hardBounceReason, providerMessageId };
  }

  if (sent) {
    // Provider accepted — deliberately NOT "delivered" until an event confirms it.
    await finalize(
      "provider_accepted",
      {
        simulated: false,
        provider: providerUsed,
        providerMessageId: providerMessageId ?? null,
        deliveryStatus: "provider_accepted",
        acceptedAt: now.toISOString(),
      },
      "email_accepted",
      "email.provider_accepted",
      { provider: providerUsed, providerMessageId: providerMessageId ?? null }
    );
    return {
      sent: true,
      simulated: false,
      sentAt: now,
      status: "provider_accepted",
      deliveryStatus: "provider_accepted",
      providerMessageId,
    };
  }

  const anyProviderConfigured = Boolean(companySmtp || systemSmtp || resendKey);

  if (!anyProviderConfigured && simulatedEmailAllowed()) {
    // Explicit demo/test mode only — clearly labelled, never production truth.
    simulated = true;
    providerUsed = "local";
    await finalize(
      "simulated",
      { simulated: true, provider: "local", deliveryStatus: "simulated" },
      "email_simulated",
      "email.simulated"
    );
    return {
      sent: false,
      simulated: true,
      status: "simulated",
      deliveryStatus: "simulated",
      reason: "Simulated send (demo mode) — no provider was used and nothing was delivered",
    };
  }

  if (!anyProviderConfigured) {
    // Fail closed: stay queued (approved), surface configuration-required.
    await finalize(
      "approved",
      {
        simulated: false,
        configurationRequired: true,
        deliveryStatus: "queued",
        lastError: "No email provider configured",
      },
      "email_configuration_required",
      "email.configuration_required"
    );
    return {
      sent: false,
      simulated: false,
      status: "approved",
      deliveryStatus: "queued",
      configurationRequired: true,
      reason: "No email provider is configured for this workspace. Configure company SMTP or Resend to send.",
    };
  }

  // Providers were configured but every attempt failed (not a bounce).
  const failureReason = providerErrors.slice(0, 3).join(" · ") || "All configured email providers failed";
  await finalize(
    "failed",
    { simulated: false, configurationRequired: false, deliveryStatus: "failed", lastError: failureReason },
    "email_failed",
    "email.failed",
    { errors: providerErrors }
  );
  return {
    sent: false,
    simulated: false,
    status: "failed",
    deliveryStatus: "failed",
    reason: failureReason,
  };
}
