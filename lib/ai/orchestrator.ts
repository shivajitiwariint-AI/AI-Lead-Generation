import { isModuleAllowedForTenant } from "@/lib/module-access";
import { resolveBusinessContext } from "@/lib/business-context";
import { canonicalIndustry } from "@/lib/industry";
import { runReview } from "./review-run";
import { discoveryTemplates } from "./industry-store";
import { evidenceKinds, type Strategy } from "./discovery-strategy";
import { loadOffers } from "./matching";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { generateText } from "@/lib/ai-gateway";
import { qualifyAndMatchLead } from "@/lib/ai/qualification";
import { generateOutreachEmail, sendEmail } from "@/lib/ai/email";
import { executeResearchRun } from "@/lib/ai/research";
import { getRealEstateConfig } from "@/lib/ai/real-estate";
import { getSoftwareConfig } from "@/lib/ai/software-outreach";
import { isAIEnabled, isAITenantEnabled } from "@/lib/ai/settings";
import { humanizeCode } from "@/lib/humanize";
import {
  automationOutreachWhere,
  isAutomationOutreachEligible,
} from "@/lib/lead-provenance";
import { remainingCapacity, resolvePilotConfig, startOfUtcDay, type PilotConfig } from "@/lib/pilot";
import { subscriptionWriteBlocked } from "@/lib/subscription-policy";
import { executeFollowupDispatch } from "@/lib/followups";
import { normalizeCampaignSettings } from "@/lib/campaigns";

/**
 * Requirement 1: autonomous AI sales workflow.
 * Requirement 2: honors the tenant's operating mode.
 * Requirement 8: honors the global takeover switch + per-lead controlMode.
 *
 * One run = one AgentRun with a step-by-step progress trail (req 7).
 */

export type StepStatus = "ok" | "skipped" | "failed";

export interface WorkflowStep {
  step: string;
  status: StepStatus;
  detail?: string;
  at: string;
}

export interface WorkflowMetrics {
  researchRuns: number;
  leadsCreated: number;
  leadsQualified: number;
  emailsDrafted: number;
  emailsSent: number;
  emailsPendingApproval: number;
  meetingsProposed: number;
  followupsHandled: number;
}

export interface WorkflowResult {
  runId: string;
  status: "completed" | "paused" | "failed";
  mode: string;
  paused: boolean;
  dryRun: boolean;
  steps: WorkflowStep[];
  summary: string;
  metrics: WorkflowMetrics;
}

interface RunOptions {
  tenantId: string;
  trigger?: "manual" | "cron" | "event";
  actorId?: string | null;
  leadId?: string;
  limits?: { maxLeads?: number };
  /** Master Phase 8: suppress sends/meetings/follow-up completion. */
  dryRun?: boolean;
}

export async function runWorkflow(opts: RunOptions): Promise<WorkflowResult> {
  const { tenantId, trigger = "manual", actorId = null, leadId, limits } = opts;
  const dayStart = startOfUtcDay();
  const maxLeads = limits?.maxLeads ?? 10;
  const steps: WorkflowStep[] = [];
  const metrics: WorkflowMetrics = {
    researchRuns: 0,
    leadsCreated: 0,
    leadsQualified: 0,
    emailsDrafted: 0,
    emailsSent: 0,
    emailsPendingApproval: 0,
    meetingsProposed: 0,
    followupsHandled: 0,
  };
  const push = (step: string, status: StepStatus, detail?: string) =>
    steps.push({ step, status, detail, at: new Date().toISOString() });

  const run = await prisma.agentRun.create({
    data: {
      tenantId,
      trigger,
      mode: "AI_WITH_APPROVAL", // snapshot placeholder, set below
      status: "running",
      leadId: leadId ?? null,
      steps: [] as any,
    },
  });

  const finish = async (status: WorkflowResult["status"], summary: string) => {
    await prisma.agentRun.update({
      where: { id: run.id },
      data: { status, summary, steps: steps as any, finishedAt: new Date() },
    });
  };

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) {
    await finish("failed", "Tenant not found");
    return { runId: run.id, status: "failed", mode: "unknown", paused: true, dryRun: opts.dryRun === true, steps, summary: "Tenant not found", metrics };
  }

  const mode = tenant.operatingMode;
  await prisma.agentRun.update({ where: { id: run.id }, data: { mode } });

  // Master Phase 8 pilot: feature-flagged (tenant config + PILOT_ENABLED).
  // Explicit dryRun always works; pilot dryRun applies whenever pilot is on.
  const pilotProfile = await prisma.companyProfile.findUnique({ where: { tenantId } });
  const pilot: PilotConfig = resolvePilotConfig(pilotProfile);
  const effectiveDryRun = opts.dryRun === true || (pilot.enabled && pilot.dryRun);

  // Global AI kill-switch (admin) — skip every AI stage, spend no tokens
  if (!(await isAIEnabled()) || !(await isAITenantEnabled(tenantId))) {
    push("load_context", "skipped", "AI is disabled by admin.");
    await finish("paused", "AI disabled by admin — no model calls made.");
    return { runId: run.id, status: "paused", mode: tenant.operatingMode, paused: true, dryRun: effectiveDryRun, steps, summary: "AI disabled by admin.", metrics };
  }

  // Global takeover switch (req 8)
  if (tenant.automationPaused) {
    push("load_context", "skipped", "Automation is paused (manual takeover active).");
    await finish("paused", "Automation paused — manual takeover active.");
    return { runId: run.id, status: "paused", mode, paused: true, dryRun: effectiveDryRun, steps, summary: "Automation paused.", metrics };
  }
  if (mode === "FULLY_MANUAL") {
    push("load_context", "skipped", "Operating mode is Fully Manual.");
    await finish("paused", "Operating mode is Fully Manual — no AI actions taken.");
    return { runId: run.id, status: "paused", mode, paused: true, dryRun: effectiveDryRun, steps, summary: "Fully manual mode.", metrics };
  }

  // Subscription lifecycle (S3/S4): expired/cancelled/suspended paid
  // subscriptions block AI automation (reads/data remain untouched).
  const subscription = await prisma.subscription.findFirst({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    select: { status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, entitlementsOverride: true, planId: true },
  });
  if (subscription) {
    const subPlan = subscription.planId
      ? await prisma.plan.findUnique({ where: { id: subscription.planId }, select: { slug: true, priceMonthly: true } })
      : null;
    if (subscriptionWriteBlocked(subscription, subPlan)) {
      push("load_context", "skipped", "Subscription is inactive or expired.");
      await finish("paused", "Subscription inactive — AI automation paused until renewal.");
      return { runId: run.id, status: "paused", mode, paused: true, dryRun: effectiveDryRun, steps, summary: "Subscription inactive.", metrics };
    }
  }
  push(
    "load_context",
    "ok",
    `Mode: ${humanizeCode(mode)}.${pilot.enabled ? " Pilot on." : ""}${effectiveDryRun ? " Dry run." : ""}`
  );

  // Optional single-lead scoping
  const scopeLeadId = leadId;

  // ----- Stage: research / lead discovery (per-country schedules) -----
  try {
    const profile = await prisma.companyProfile.findUnique({
      where: { tenantId },
    });
    if (!isModuleAllowedForTenant(tenant.enabledModules as string[]|null,"research")) throw new Error("Research disabled for this workspace.");
    const strategy=(await prisma.researchSource.findFirst({where:{tenantId,sourceType:"discovery_profile",approved:true},
      orderBy:[{createdAt:"desc"},{id:"desc"}],select:{config:true}}))?.config as unknown as Strategy|undefined;
    const target = ((profile?.targetMarket ?? {}) as Record<string, any>) ?? {};
    const businessCtx = resolveBusinessContext({ company: profile as any });
    const locations: string[] = businessCtx.locations;
    const freqMap = ((target.searchFrequencies ?? {}) as Record<string, any>) ?? {};
    const segments = businessCtx.segments.join(", ");
    const reConfig = getRealEstateConfig(profile as any);
    const swConfig = getSoftwareConfig(profile as any);
    const perSearch = swConfig.enabled ? swConfig.maxResults || 5 : reConfig.enabled ? reConfig.maxResults || 5 : 5;

    const [pendingCount, recentRuns] = await Promise.all([
      prisma.researchRun.count({ where: { tenantId, status: "pending" } }),
      prisma.researchRun.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    // Determine which countries are due.
    // - Manual (Ask AI button): always search every enabled country (explicit user intent).
    // - Cron: only search countries whose interval has elapsed since last run (saves tokens).
    const now = Date.now();
    const dueCountries: string[] = [];
    let skippedDue = 0;

    const countriesToCheck = locations.length ? locations : [""];
    for (const country of countriesToCheck) {
      const key = country || "all";
      const cfg = freqMap[key] ?? (country ? freqMap[country] : undefined);
      const enabled = cfg?.enabled === undefined ? true : !!cfg.enabled;
      if (!enabled) continue;

      if (trigger === "manual" || scopeLeadId) {
        if (country) dueCountries.push(country);
        continue;
      }

      const everyHours = Number(cfg?.everyHours ?? 24) || 24;
      const last = country
        ? recentRuns.find((r) => {
            const loc = (r.criteria as any)?.location;
            if (typeof loc !== "string") return false;
            const needle = country.toLowerCase();
            return (
              loc.toLowerCase() === needle ||
              loc.toLowerCase().split(",").map((s) => s.trim()).includes(needle)
            );
          })
        : null;
      const lastAt = last ? (last.completedAt ?? last.createdAt).getTime() : null;
      const due = lastAt == null || now - lastAt >= everyHours * 3600000;
      if (due) {
        if (country) dueCountries.push(country);
      } else {
        skippedDue++;
      }
    }

    // Master Phase 8 pilot: daily prospect target as a hard cap on new
    // discovery (counted from today's genuinely sourced leads).
    let pilotProspectNote = "";
    let effectivePerSearch = perSearch;
    if (pilot.enabled && !scopeLeadId) {
      const usedToday = await prisma.lead.count({
        where: { tenantId, dataOrigin: "live_source", createdAt: { gte: dayStart } },
      });
      const remaining = remainingCapacity(pilot.dailyTargets.prospects, usedToday);
      if (remaining <= 0) {
        dueCountries.length = 0;
        pilotProspectNote = " Pilot daily prospect target reached — discovery skipped.";
      } else {
        effectivePerSearch = Math.min(perSearch, remaining);
      }
    }

    if(strategy && !scopeLeadId && pendingCount===0 && dueCountries.length>0){
      if(!strategy.scheduled) push("discover","skipped","Free-only profile. Scheduled evidence review is off.");
      else {
        const template=(await discoveryTemplates()).find(t=>t.industry===strategy.industry&&t.enabled);
        if (!template?.modes.includes("requirement") || canonicalIndustry(profile?.industry)!==strategy.industry ||
          strategy.products.some(p=>!loadOffers(profile).some(o=>o.name===p))) throw new Error("Review the approved discovery profile.");
        strategy.sources=(strategy.sources??[...evidenceKinds]).filter(k=>!template.sources||template.sources.includes(k));
        const issues:string[]=[];
        for(const country of dueCountries.slice(0,5)){
          const review=await runReview(tenantId,actorId??null,strategy,{mode:"requirement",products:[],buyer:"",
            location:country,keywords:[],exclude:[],minimum:35,limit:Math.min(5,effectivePerSearch)},{scheduled:true});
          metrics.researchRuns++;
          if(!["completed","no_matches"].includes(review.status)) issues.push(review.error??review.status);
        }
        push("discover",issues.length?"failed":"ok",issues.length?issues.join(" ").slice(0,500):"Evidence reviewed. Owner acceptance required.");
      }
    } else if (!scopeLeadId && pendingCount === 0 && dueCountries.length > 0) {
      for (const country of dueCountries) {
        await prisma.researchRun.create({
          data: {
            tenantId,
            query: [
              profile?.description,
              segments ? `Target segments: ${segments}` : "",
              country ? `Location: ${country}` : "",
            ]
              .filter(Boolean)
              .join(". ")
              .slice(0, 500) || "Find new B2B customers matching our target market.",
            discoveryType: "potential_businesses",
            criteria: {
              ...(profile?.industry ? { industry: profile.industry } : {}),
              ...(country ? { location: country } : {}),
              ...(segments ? { keywords: segments } : {}),
              trigger: trigger==="manual"?"manual":"scheduler",
              maxResults: effectivePerSearch,
              discoveryType: "potential_businesses",
            },
            status: "pending",
            createdById: actorId,
          },
        });
      }
      push(
        "discover",
        "ok",
        `Created ${dueCountries.length} discovery run(s): ${dueCountries.join(", ")}.${pilotProspectNote}`
      );
    } else if (!scopeLeadId && pendingCount === 0 && dueCountries.length === 0) {
      push(
        "discover",
        "skipped",
        pilotProspectNote
          ? pilotProspectNote.trim()
          : skippedDue > 0
            ? `${skippedDue} country(ies) not due yet (per schedule).`
            : "No countries configured / all disabled."
      );
    }

    const pendingRuns = await prisma.researchRun.findMany({
      where: { tenantId, status: "pending" },
      take: 5,
      orderBy: { createdAt: "asc" },
    });
    if (pendingRuns.length === 0) {
      push("research", "skipped", "No pending research runs.");
    } else {
      let totalCreated = 0;
      const issues: string[] = [];
      for (const r of pendingRuns) {
        const out = await executeResearchRun({ tenantId, runId: r.id, actorId });
        totalCreated += out.createdCount;
        if (!["completed", "no_matches"].includes(out.status)) issues.push(out.error ?? out.status);
      }
      metrics.researchRuns += pendingRuns.length;
      metrics.leadsCreated += totalCreated;
      if (issues.length) push("research", "failed", issues.join(" · ").slice(0, 500));
      else push("research", "ok", `${pendingRuns.length} run(s) executed, ${totalCreated} new lead(s).`);
    }
  } catch (err) {
    push("research", "failed", (err as Error).message.slice(0, 200));
  }

  // ----- Stage: qualify + match (req 5) -----
  try {
    let qualifyTake = maxLeads;
    let pilotQualifyNote = "";
    if (pilot.enabled && !scopeLeadId) {
      const usedToday = await prisma.leadQualificationResult.count({
        where: { tenantId, createdAt: { gte: dayStart } },
      });
      const remaining = remainingCapacity(pilot.dailyTargets.qualified, usedToday);
      qualifyTake = Math.min(maxLeads, remaining);
      if (remaining <= 0) pilotQualifyNote = " Pilot daily qualified target reached.";
    }
    const candidates = await prisma.lead.findMany({
      where: {
        tenantId,
        controlMode: "ai",
        ...(scopeLeadId ? { id: scopeLeadId } : {}),
        status: { in: ["new", "unreviewed"] },
      },
      orderBy: { createdAt: "desc" },
      take: Math.max(0, qualifyTake),
    });
    let qualified = 0;
    for (const l of candidates) {
      try {
        const out = await qualifyAndMatchLead({
          tenantId,
          leadId: l.id,
          actorId,
          actorType: "ai",
        });
        qualified++;
        // audit roll-up handled per-lead; orchestrator audit for stage summary below
      } catch (err) {
        console.error("[orchestrator] qualify failed for", l.id, (err as Error).message);
      }
    }
    metrics.leadsQualified += qualified;
    push("qualify", candidates.length ? "ok" : "skipped", `${qualified}/${candidates.length} lead(s) qualified & matched.${pilotQualifyNote}`);
  } catch (err) {
    push("qualify", "failed", (err as Error).message.slice(0, 200));
  }

  // ----- Stage: outreach (req 6) -----
  try {
    // Master Phase 9: per-campaign daily communication caps (snapshot leads).
    const leadCampaignRemaining = new Map<string, number>();
    if (!scopeLeadId) {
      const activeCampaigns = await prisma.campaign.findMany({
        where: { tenantId, status: "active" },
        select: { id: true, settings: true },
      });
      for (const campaign of activeCampaigns) {
        const settings = normalizeCampaignSettings(campaign.settings);
        const links = await prisma.campaignLead.findMany({
          where: { tenantId, campaignId: campaign.id },
          select: { leadId: true },
        });
        if (!links.length) continue;
        const used = await prisma.message.count({
          where: {
            tenantId,
            channel: "email",
            createdAt: { gte: dayStart },
            leadId: { in: links.map((l) => l.leadId) },
          },
        });
        const remaining = remainingCapacity(settings.dailyCommunicationLimit, used);
        for (const link of links) {
          const prev = leadCampaignRemaining.get(link.leadId);
          leadCampaignRemaining.set(link.leadId, prev === undefined ? remaining : Math.min(prev, remaining));
        }
      }
    }

    let outreachTake = maxLeads;
    let pilotDraftNote = "";
    if (pilot.enabled && !scopeLeadId) {
      const usedToday = await prisma.message.count({
        where: { tenantId, channel: "email", generatedBy: "ai", createdAt: { gte: dayStart } },
      });
      const remaining = remainingCapacity(pilot.dailyTargets.drafts, usedToday);
      outreachTake = Math.min(maxLeads, remaining);
      if (remaining <= 0) pilotDraftNote = " Pilot daily draft target reached.";
    }
    const qualifiedLeads = await prisma.lead.findMany({
      where: {
        tenantId,
        controlMode: "ai",
        ...(scopeLeadId ? { id: scopeLeadId } : {}),
        status: "qualified",
        email: { not: null },
        lastContactedAt: null,
        // Master Phase 3: automated outreach never targets mock/demo or
        // unknown-origin leads, nor invalid/needs-review records.
        ...automationOutreachWhere,
      },
      orderBy: { score: "desc" },
      take: Math.max(0, outreachTake),
    });
    let drafted = 0;
    let sent = 0;
    let pending = 0;
    for (const l of qualifiedLeads) {
      // Defence in depth: re-check provenance eligibility per lead.
      if (!isAutomationOutreachEligible(l)) continue;
      const campaignRemaining = leadCampaignRemaining.get(l.id);
      if (campaignRemaining !== undefined && campaignRemaining <= 0) continue;
      // skip suppressed contacts
      const suppressed = await prisma.suppressionEntry.findFirst({
        where: { tenantId, contactHash: emailHash(l.email!), channel: "email" },
      });
      if (suppressed) continue;

      try {
        const gen = await generateOutreachEmail({
          tenantId,
          leadId: l.id,
          purpose: "intro",
          actorId,
          actorType: "ai",
        });
        drafted++;
        if (campaignRemaining !== undefined) {
          leadCampaignRemaining.set(l.id, campaignRemaining - 1);
        }
        if (gen.status === "approved" && !effectiveDryRun) {
          await sendEmail({ tenantId, messageId: gen.messageId, actorId, actorType: "ai" });
          sent++;
        } else {
          pending++;
        }
      } catch (err) {
        console.error("[orchestrator] outreach failed for", l.id, (err as Error).message);
      }
    }
    metrics.emailsDrafted += drafted;
    metrics.emailsSent += sent;
    metrics.emailsPendingApproval += pending;
    push(
      "outreach",
      qualifiedLeads.length ? "ok" : "skipped",
      `${effectiveDryRun ? "Dry run: " : ""}${drafted} email(s) drafted — ${sent} sent, ${pending} awaiting approval.${pilotDraftNote}`
    );
  } catch (err) {
    push("outreach", "failed", (err as Error).message.slice(0, 200));
  }

  // ----- Stage: meetings (req 9) -----
  try {
    const hotLeads = await prisma.lead.findMany({
      where: {
        tenantId,
        controlMode: "ai",
        ...(scopeLeadId ? { id: scopeLeadId } : {}),
        status: "qualified",
        score: { gte: 60 },
        // Same provenance gate as outreach (Master Phase 3).
        ...automationOutreachWhere,
      },
      orderBy: { score: "desc" },
      take: 3,
    });
    let proposed = 0;
    let wouldPropose = 0;
    for (const l of hotLeads) {
      if (!isAutomationOutreachEligible(l)) continue;
      if (effectiveDryRun) {
        wouldPropose++;
        continue;
      }
      const existingMeeting = await prisma.meeting.findFirst({
        where: { tenantId, leadId: l.id, status: { in: ["proposed", "scheduled"] } },
      });
      if (existingMeeting) continue;
      const starts = new Date();
      starts.setDate(starts.getDate() + 2);
      starts.setHours(10, 0, 0, 0);
      const ends = new Date(starts);
      ends.setMinutes(ends.getMinutes() + 30);
      await prisma.meeting.create({
        data: {
          tenantId,
          leadId: l.id,
          title: `Discovery call — ${l.name}`,
          startsAt: starts,
          endsAt: ends,
          status: "proposed",
          notes: "Proposed by AI based on high qualification score. Awaiting confirmation.",
          createdBy: "ai",
        },
      });
      await recordLeadActivity({
        tenantId,
        leadId: l.id,
        actorId,
        activityType: "meeting_proposed",
        payload: { title: `Discovery call — ${l.name}`, startsAt: starts.toISOString() },
      });
      proposed++;
    }
    metrics.meetingsProposed += proposed;
    push(
      "meetings",
      hotLeads.length ? "ok" : "skipped",
      effectiveDryRun
        ? `Dry run: ${wouldPropose} meeting(s) would be proposed.`
        : `${proposed} meeting(s) proposed.`
    );
  } catch (err) {
    push("meetings", "failed", (err as Error).message.slice(0, 200));
  }

  // ----- Stage: follow-ups -----
  try {
    const due = await prisma.followupTask.findMany({
      where: { tenantId, status: "pending", dueAt: { lte: new Date() } },
      take: maxLeads,
    });
    let handled = 0;
    for (const f of due) {
      const lead = await prisma.lead.findFirst({ where: { id: f.leadId, tenantId } });
      if (!lead || lead.controlMode !== "ai") continue;
      if (effectiveDryRun) {
        handled++; // would-handle count only; task stays pending
        continue;
      }
      // Master Phase 9: real lifecycle — draft for approval or recorded stop.
      const result = await executeFollowupDispatch({ tenantId, followupId: f.id, actorId }).catch(() => null);
      if (!result?.processed) continue;
      handled++;
    }
    metrics.followupsHandled += handled;
    push(
      "followups",
      due.length ? "ok" : "skipped",
      effectiveDryRun
        ? `Dry run: ${handled}/${due.length} due follow-up(s) would be handled.`
        : `${handled}/${due.length} due follow-up(s) handled.`
    );
  } catch (err) {
    push("followups", "failed", (err as Error).message.slice(0, 200));
  }

  const outcome = steps.some(s=>s.status==="failed") ? "failed" : "completed";
  const summary =
    steps
      .filter((s) => s.step !== "load_context" && (s.status === "ok" || s.status === "failed"))
      .map((s) => `${s.step}: ${s.detail ?? s.status}`)
      .join(" | ") + (effectiveDryRun ? " Dry run — nothing was sent." : "");

  await recordAudit({
    tenantId,
    actorId,
    actorType: "ai",
    action: "workflow."+outcome,
    category: "workflow",
    targetType: "agent_run",
    targetId: run.id,
    metadata: { trigger, mode, steps: steps.length, summary, metrics, dryRun: effectiveDryRun, pilotEnabled: pilot.enabled },
  });

  await finish(outcome, summary);
  return { runId: run.id, status: outcome, mode, paused: false, dryRun: effectiveDryRun, steps, summary, metrics };
}

// helper re-exported for orchestrator consumers
export function emailHash(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
