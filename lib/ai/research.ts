import { assessDuplicate } from "@/lib/lead-dedupe";
import { businessContextPromptLines, salesObjectiveText } from "@/lib/business-context";
import { prisma } from "@/lib/prisma";
import { generateText } from "@/lib/ai-gateway";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { loadOffers, matchOffers } from "@/lib/ai/matching";
import {
  confidenceScore,
  deriveObservedInferred,
  effectiveDiscoveryType,
  explicitBudget,
  explicitDeadline,
  normalizeDiscoveryType,
  parseExplicitDate,
  researchTypeBlocker,
} from "@/lib/ai/discovery-types";
import { getRealEstateConfig, buildResearchFragment } from "@/lib/ai/real-estate";
import { getSoftwareConfig, buildResearchFragment as buildSoftwareResearchFragment } from "@/lib/ai/software-outreach";
import { discoverRealCandidates } from "@/lib/ai/discovery";
import { verifyEmail } from "@/lib/ai/email-verifier";
import { verifyPhone } from "@/lib/ai/phone-verifier";
import { rankCandidates, type QualityConfig } from "@/lib/ai/lead-quality";
import { discoveryOutcome, safeProviderError } from "@/lib/ai/discovery-outcome";
import {
  deriveResearchVerification,
  originForResearch,
  syntheticDiscoveryAllowed,
} from "@/lib/lead-provenance";
import { PlanLimitError, assertPlanCapacity, withTenantCapacityLock } from "@/lib/plan-limits";
import { normalizeOrgName } from "@/lib/lead-dedupe";
import type { Prisma } from "@prisma/client";

function normalizeDomain(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return String(value).toLowerCase().replace(/^www\./i, "").split("/")[0] || null;
  }
}

/**
 * Requirement 4: online research using approved sources.
 * executeResearchRun() is shared by the research API and the orchestrator.
 */

export interface RunResearchOptions {
  tenantId: string;
  runId: string;
  actorId?: string | null;
}

export async function executeResearchRun(opts: RunResearchOptions): Promise<{
  runId: string;
  status: string;
  foundCount: number;
  createdCount: number;
  error?: string;
  liveErrors?: string[];
}> {
  const { tenantId, runId } = opts;

  const run = await prisma.researchRun.findFirst({ where: { id: runId, tenantId } });
  if (!run) throw new Error("Research run not found");
  const source = run.sourceId
    ? await prisma.researchSource.findFirst({ where: { id: run.sourceId, tenantId, approved: true } })
    : null;


  const profile = await prisma.companyProfile.findUnique({ where: { tenantId } });

  let createdCount = 0;
  let foundCount = 0;
  const claimed=await prisma.researchRun.updateMany({
    where:{id:runId,tenantId,status:"pending"},data:{status:"running",startedAt:new Date()},
  });
  if (!claimed.count) {
    const latest=await prisma.researchRun.findFirstOrThrow({where:{id:runId,tenantId}});
    return {runId,status:latest.status,foundCount:latest.foundCount,createdCount:latest.createdCount,error:latest.error??undefined};
  }
  await recordAudit({
    tenantId,
    actorId: opts.actorId ?? null,
    actorType: "ai",
    action: "research.started",
    category: "research",
    targetType: "research_run",
    targetId: runId,
    metadata: { sourceId: run.sourceId, query: run.query },
  });

  try {
    const offers = loadOffers(profile as any);
    const criteria = (run.criteria ?? {}) as Record<string, any>;
    const reConfig = getRealEstateConfig(profile as any);
    const swConfig = getSoftwareConfig(profile as any);
    const fallbackPerSearch = swConfig.enabled ? swConfig.maxResults : reConfig.enabled ? reConfig.maxResults : 5;
    const maxResults = Math.min(Math.max(Number(criteria.maxResults) || fallbackPerSearch || 5, 1), 20);
    // Minimum relevance gate: only genuinely relevant businesses become leads.
    const minRelevance = Math.min(Math.max(Number(criteria.minRelevance) || 20, 0), 100);
    const qualityConfig: QualityConfig = {
      industry: criteria.industry ?? profile?.industry ?? null,
      keywords: criteria.keywords ?? null,
      location: criteria.location ?? null,
      offers,
      websiteReachable: false,
    };
    let candidates: any[] = [];
    let liveSources: string[] = [];
    let liveErrors: string[] = [];
    let usedLive = false;
    let mock = false;

    // Master Phase 5: discovery type governs which (permitted) sources may
    // run. Types without a configured permitted source fail closed.
    const discoveryType = normalizeDiscoveryType(
      criteria.discoveryType ?? (run as any).discoveryType
    );
    const typeBlocker = researchTypeBlocker(discoveryType);
    if (typeBlocker) liveErrors.push(typeBlocker);

    // Prefer real data from configured official APIs. AI generation is only a
    // fallback when no live source returned candidates for this query.
    let completedSources: string[] = [];
    const freeOnly = await prisma.researchSource.findFirst({
      where: { tenantId, approved: true, sourceType: "discovery_profile" }, select: { id: true },
    });
    if (freeOnly) liveErrors.push("Free only policy blocks unverified external costs. Use the evidence search.");
    // Only owner-authorized API adapters may execute. A URL or directory label grants no access.
    const approved=await prisma.researchSource.findMany({where:{tenantId,approved:true,sourceType:"api",
      ...(run.sourceId?{id:run.sourceId}:{})},select:{config:true}});
    const allowedProviders=approved.flatMap(r=>{
      const c=r.config as {provider?:string;allowLive?:boolean;approvedBy?:string}|null;
      return c?.allowLive===true && c.approvedBy && c.provider ? [c.provider] : [];
    });
    if (!typeBlocker && !freeOnly && !allowedProviders.length && !syntheticDiscoveryAllowed(criteria))
      liveErrors.push("Permission denied. Choose a company-approved API or use reviewed evidence.");
    if (!typeBlocker && !freeOnly && allowedProviders.length && !syntheticDiscoveryAllowed(criteria)) {
      try {
        const live = await discoverRealCandidates({
          tenantId,
          allowedProviders,
          query: run.query ?? "",
          location: criteria.location ?? null,
          industry: criteria.industry ?? profile?.industry ?? null,
          maxResults,
        });
        liveErrors = live.errors;
        completedSources = live.completed;
        if (live.candidates.length > 0) {
          candidates = live.candidates;
          liveSources = live.sources;
          usedLive = true;
        }
      } catch (e: any) {
        liveErrors.push(safeProviderError(e));
      }
    }

    // Master Phase 3 (fail-closed): AI-invented candidates are synthetic
    // demo data, never production discovery. Production runs that find no
    // live candidates return an honest empty result instead of inventing
    // companies/contacts. Synthetic generation requires explicit demo
    // opt-in on the run AND the platform ALLOW_SYNTHETIC_DISCOVERY switch.
    let synthetic = false;
    if (!typeBlocker && !freeOnly && !completedSources.length && !liveErrors.length && !syntheticDiscoveryAllowed(criteria)) {
      liveErrors.push("No authorized live search source is configured.");
    }

    if (!typeBlocker && !freeOnly && !usedLive && !liveErrors.length && syntheticDiscoveryAllowed(criteria)) {
      synthetic = true;
      const prompt = [
        `Company: ${profile?.description ?? "a business seeking new customers"}`,
        `Industry focus: ${criteria.industry ?? profile?.industry ?? "general"}`,
        `Location: ${criteria.location ?? "any"}`,
        `Company size: ${criteria.companySize ?? "any"}`,
        `Keywords: ${criteria.keywords ?? ""}`,
        `Sales objectives: ${salesObjectiveText(profile as any) || "not set"}`,
        ...businessContextPromptLines(profile as any),
        `Offer catalog: ${offers.map((o) => o.name).join(", ") || "generic services"}`,
        `Approved source: ${source?.name ?? "any"} (${source?.sourceType ?? "search"})`,
        `User-provided target description: ${run.query ?? ""}`,
        `Structured criteria: ${JSON.stringify(criteria)}`,
        ...buildResearchFragment(reConfig),
        ...buildSoftwareResearchFragment(swConfig),
        `Return up to ${maxResults} SYNTHETIC DEMO candidate companies matching the criteria (these are fictional demo records, clearly not real businesses), each with a contact name, title, email, phone, website, industry, location and a short reason they are a good fit.`,
        reConfig.enabled && `For real estate leads also include propertyInterest, budget, linkedin and sourcePlatform.`,
        swConfig.enabled && `For software leads also include website analysis (outdated UI, mobile, dashboard, performance, automation, inventory, appointment, ERP gaps) and LinkedIn.`,
      ].filter(Boolean).join("\n");

      const ai = await generateText({
        moduleKey: "company_research",
        tenantId,
        prompt,
        systemPrompt:
          'You discover B2B leads. Respond with ONLY JSON: {"candidates":[{"name":string,"title":string,"company":string,"email":string,"phone":string,"website":string,"industry":string,"location":string,"reason":string,"propertyInterest":string,"budget":string,"linkedin":string,"sourcePlatform":string}]}',
        maxTokens: 2000,
        temperature: 0.5,
      });
      mock = ai.mock;

      try {
        const parsed = JSON.parse(ai.text);
        if (Array.isArray(parsed?.candidates)) candidates = parsed.candidates;
      } catch {
        const m = ai.text.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            const parsed = JSON.parse(m[0]);
            if (Array.isArray(parsed?.candidates)) candidates = parsed.candidates;
          } catch {
            /* leave empty */
          }
        }
      }
    }

    foundCount=candidates.length;
    // De-dup by email, phone, website or company against existing tenant leads.
    const existing = await prisma.lead.findMany({
      where: { tenantId },
      select: { email: true, phone: true, website: true, company: true },
    });
    const existingEmails = new Set(existing.map((l) => (l.email || "").toLowerCase()).filter(Boolean));
    const existingPhones = new Set(existing.map((l) => (l.phone || "").replace(/\D/g, "")).filter(Boolean));
    const existingWebsites = new Set(existing.map((l) => normalizeDomain(l.website)).filter(Boolean));
    const existingCompanies = new Set(
      existing.map((l) => normalizeOrgName(l.company)).filter(Boolean)
    );

    // ---- PASS 1: verify + dedupe + website status (data quality gate) ----
    type Prepared = {
      c: any;
      email: string | null;
      phoneValue: string | null;
      emailVerified: boolean;
      phoneVerified: boolean;
      domain: string | null;
      companyKey: string;
    };
    const prepared: Prepared[] = [];
    let duplicates = 0;

    for (const c of candidates) {
      if (!c?.name || !c?.company) continue;

      // --- Email verification (domain exists, not disposable, deliverable) ---
      const email = c.email ? String(c.email).slice(0, 255) : null;
      let emailVerified = false;
      if (email) {
        if (existingEmails.has(email.toLowerCase())) { duplicates++; continue; }
        const emailResult = synthetic ? {valid:true,deliverable:false} : await verifyEmail(email, tenantId, false);
        if (!emailResult.valid) continue; // skip disposable / undeliverable
        emailVerified = emailResult.deliverable === true;
      }

      // --- Phone verification (format + reachable where supported) ---
      let phoneVerified = false;
      let phoneValue: string | null = null;
      if (c.phone) {
        const phoneDigits = String(c.phone).replace(/\D/g, "");
        if (phoneDigits && existingPhones.has(phoneDigits)) { duplicates++; continue; }
        const phoneResult = await verifyPhone(String(c.phone), tenantId);
        if (!phoneResult.valid) continue;
        phoneValue = phoneResult.e164 ?? String(c.phone).slice(0, 50);
        phoneVerified = phoneResult.verified;
      }

      // Listings do not authorize separate requests to the listed website.
      const domain = normalizeDomain(c.website);

      // --- Duplicate removal against current batch + existing leads ---
      if (domain && existingWebsites.has(domain)) { duplicates++; continue; }
      const companyKey = normalizeOrgName(c.company);
      if (existingCompanies.has(companyKey)) { duplicates++; continue; }

      prepared.push({
        c: { ...c, emailVerified, phoneVerified, websiteSignals: c.websiteSignals ?? [] },
        email,
        phoneValue,
        emailVerified,
        phoneVerified,
        domain,
        companyKey,
      });
      // Mark so the rest of this batch is also de-duplicated against it.
      if (email) existingEmails.add(email.toLowerCase());
      if (phoneValue) existingPhones.add(phoneValue.replace(/\D/g, ""));
      if (domain) existingWebsites.add(domain);
      existingCompanies.add(companyKey);

    }

    // ---- PASS 2: rank by relevance then quality; keep only the best ----
    const ranked = rankCandidates(prepared.map((p) => p.c), qualityConfig, {
      minRelevance,
      limit: maxResults,
    });


    const createdLeadIds: string[] = [];

    for (const rankedItem of ranked) {
      const c = rankedItem;
      const p = prepared.find((x) => x.c === c || x.c.company === c.company && x.c.name === c.name);
      const email = p?.email ?? (c.email ? String(c.email).slice(0, 255) : null);
      const phoneValue = p?.phoneValue ?? null;
      const emailVerified = p?.emailVerified ?? false;
      const phoneVerified = p?.phoneVerified ?? false;
      const domain = p?.domain ?? normalizeDomain(c.website);
      const companyKey = p?.companyKey ?? String(c.company).toLowerCase().trim();

      const requirement = [
        c.reason ? String(c.reason).slice(0, 250) : "",
        c.propertyInterest ? `Property interest: ${String(c.propertyInterest).slice(0, 100)}` : "",
        c.budget ? `Budget: ${String(c.budget).slice(0, 80)}` : "",
        c.linkedin ? `LinkedIn: ${String(c.linkedin).slice(0, 150)}` : "",
        c.websiteAnalysis ? `Website: ${String(c.websiteAnalysis).slice(0, 150)}` : "",
        c.sourceUrl ? `Source: ${String(c.sourceUrl).slice(0, 150)}` : "",
      ]
        .filter(Boolean)
        .join(" | ")
        .slice(0, 500) || null;

      const dataOrigin = originForResearch(usedLive, synthetic);
      const verificationStatus = deriveResearchVerification({
        usedLive,
        synthetic,
        emailVerified,
        phoneVerified,
      });

      // Master Phase 5: discovery provenance + observed-vs-inferred split.
      const effectiveType = effectiveDiscoveryType(
        discoveryType,
        c.sourcePlatform ?? null,
        synthetic
      );
      const { observed, inferred } = deriveObservedInferred(c, usedLive, synthetic);
      const recommended = matchOffers(
        {
          requirement: c.reason ?? null,
          industry: c.industry ?? profile?.industry ?? null,
          company: String(c.company),
          location: c.location ?? null,
        },
        offers
      ).matches[0]?.offer ?? null;
      const evidence = JSON.stringify({
        discoveryType: effectiveType,
        sourcePlatform: c.sourcePlatform ?? source?.name ?? null,
        sourceUrl: c.sourceUrl ?? null,
        externalId: c.externalId ?? null,
        websiteSignals: c.websiteSignals ?? null,
        performanceScore: c.performanceScore ?? null,
        discoveredAt: new Date().toISOString(),
      });

      let lead;
      try {
        lead = await withTenantCapacityLock(tenantId, async (tx) => {
          // A second worker may have inserted the same business since ranking.
          await tx.$queryRaw`SELECT id FROM Tenant WHERE id=${tenantId} FOR UPDATE`;
          const latest=await tx.lead.findMany({where:{tenantId},select:{email:true,phone:true,website:true,company:true}});
          if(latest.some(l=>assessDuplicate({email,phone:phoneValue,website:c.website,company:c.company},l).isDuplicate)) return null;
          await assertPlanCapacity(tx, tenantId, "maxLeads");
          return tx.lead.create({
            data: {
              tenantId,
              name: String(c.name).slice(0, 200),
              email: email || null,
              phone: phoneValue,
              company: c.title ? `${String(c.company).slice(0, 180)} (${String(c.title).slice(0, 40)})` : String(c.company).slice(0, 200),
              website: c.website ? String(c.website).slice(0, 500) : null,
              industry: c.industry ? String(c.industry).slice(0, 100) : profile?.industry ?? null,
              location: c.location ? String(c.location).slice(0, 200) : null,
              requirement,
              status: "new",
              score: 0,
              consentMarketing: false,
              verified: false,
              emailVerified,
              phoneVerified,
              dataOrigin,
              verificationStatus,
              discoveryType: effectiveType,
              sourceProvider: c.sourcePlatform ? String(c.sourcePlatform).slice(0, 100) : (source?.name ?? null),
              sourceUrl: c.sourceUrl ? String(c.sourceUrl).slice(0, 500) : null,
              sourcePublishedAt: usedLive && !synthetic ? parseExplicitDate(c.publishedAt) : null,
              deadline: explicitDeadline(c, usedLive, synthetic),
              budget: explicitBudget(c, usedLive, synthetic),
              observedRequirement: observed,
              inferredRequirement: inferred,
              evidence,
              recommendedProduct: recommended ? String(recommended).slice(0, 200) : null,
              confidenceScore: confidenceScore(c.confidence ?? c.sourceConfidence),
              lastVerifiedAt: verificationStatus === "verified" ? new Date() : null,
              relevanceScore: c.quality.relevanceScore,
              dataQualityScore: c.quality.dataQualityScore,
              controlMode: "ai",
            },
          });
        });
      } catch (err) {
        if (err instanceof PlanLimitError) {
          liveErrors.push(err.message);
          break;
        }
        throw err;
      }

      if (!lead) {duplicates++; continue;}
      createdCount++;
      await prisma.leadSource.create({
        data: {
          tenantId,
          leadId: lead.id,
          sourceType: "research",
          externalId: runId,
          attribution: JSON.stringify({
            researchRunId: runId,
            sourceId: run.sourceId,
            sourceName: source?.name ?? null,
            sourcePlatform: c.sourcePlatform ?? source?.name ?? null,
            reason: c.reason ?? null,
            propertyInterest: c.propertyInterest ?? null,
            budget: c.budget ?? null,
            linkedin: c.linkedin ?? null,
            websiteAnalysis: c.websiteAnalysis ?? null,
            websiteSignals: c.websiteSignals ?? null,
            performanceScore: c.performanceScore ?? null,
            sourceUrl: c.sourceUrl ?? null,
            externalId: c.externalId ?? null,
            discoveredAt: new Date().toISOString(),
            // External discoveries stay unverified until a human checks them.
            verified: false,
            confidence: c.confidence ?? c.sourceConfidence ?? null,
            live: usedLive,
            mock,
            // Master Phase 3 provenance (explicit; live/mock kept for compat).
            dataOrigin,
            verificationStatus,
            // Master Phase 5 discovery provenance.
            discoveryType: effectiveType,
            recommendedProduct: recommended,
            synthetic,
            relevanceScore: c.quality.relevanceScore,
            dataQualityScore: c.quality.dataQualityScore,
            qualityReasons: c.quality.reasons,
            emailVerified,
            phoneVerified,
          }),
        },
      });

      // Master Phase 9: link campaign-discovered leads to their campaign.
      const runCampaignId = typeof criteria.campaignId === "string" ? criteria.campaignId : null;
      if (runCampaignId) {
        const campaign = await prisma.campaign.findFirst({
          where: { id: runCampaignId, tenantId },
          select: { id: true },
        });
        if (campaign) {
          await prisma.campaignLead.upsert({
            where: { campaignId_leadId: { campaignId: campaign.id, leadId: lead.id } },
            create: { tenantId, campaignId: campaign.id, leadId: lead.id, status: "discovered" },
            update: {},
          }).catch(() => {});
        }
      }

      await recordLeadActivity({
        tenantId,
        leadId: lead.id,
        actorId: opts.actorId ?? null,
        activityType: "lead_created",
        payload: {
          source: "research", runId, mock, live: usedLive,
          dataOrigin, verificationStatus, synthetic, discoveryType: effectiveType,
          relevanceScore: c.quality.relevanceScore,
          dataQualityScore: c.quality.dataQualityScore,
        },
      });

      createdLeadIds.push(lead.id);
    }

    const status = discoveryOutcome(candidates.length, createdCount, liveErrors);
    const message = liveErrors.length ? liveErrors.join(" · ").slice(0, 1500)
      : !createdCount ? (candidates.length ? `${duplicates} duplicates. Remaining candidates did not pass validation or scoring.` : "No matching records from the completed sources.") : null;
    await prisma.researchRun.update({
      where: { id: runId },
      data: {
        status,
        criteria: { ...criteria, diagnostics: { completedSources, errors:liveErrors, synthetic, duplicates,
          rejected: Math.max(0,candidates.length - duplicates - ranked.length), qualified: ranked.length, createdCount,
          billing: "unknown" } } as Prisma.InputJsonValue,
        results: ranked as unknown as Prisma.InputJsonValue,
        foundCount: candidates.length,
        createdCount,
        completedAt: new Date(),
        error: message,
      },
    });

    await recordAudit({
      tenantId,
      actorId: opts.actorId ?? null,
      actorType: "ai",
      action: "research." + status,
      category: "research",
      targetType: "research_run",
      targetId: runId,
      metadata: {
        found: candidates.length,
        qualified: ranked.length,
        created: createdCount,
        leadIds: createdLeadIds,
        minRelevance,
        mock,
        live: usedLive,
        synthetic,
        discoveryType,
        dataOrigin: originForResearch(usedLive, synthetic),
        liveSources,
        liveErrors,
      },
    });

    return { runId, status, foundCount: candidates.length, createdCount, liveErrors, error: message ?? undefined };
  } catch (err) {
    const e = err as Error;
    const msg = e instanceof PlanLimitError ? "Subscription limit reached" : "Research processing or persistence failed. Review the run before retrying.";
    const status=createdCount ? "partial_success" : "failed";
    await prisma.researchRun.update({
      where: { id: runId },
      data: { status, createdCount, foundCount, error: msg.slice(0, 2000), completedAt: new Date() },
    });
    await recordAudit({
      tenantId,
      actorId: opts.actorId ?? null,
      actorType: "ai",
      action: "research."+status,
      category: "research",
      targetType: "research_run",
      targetId: runId,
      metadata: { error: msg.slice(0, 500) },
    });
    return { runId, status, foundCount, createdCount, error: msg };
  }
}
