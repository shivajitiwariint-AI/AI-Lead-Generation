import { runReview } from "@/lib/ai/review-run";
import { canonicalIndustry } from "@/lib/industry";
import { campaignSearch } from "@/lib/ai/discovery-campaign";
import { parseEvidenceCSV, reviewWebsite } from "@/lib/ai/discovery-import";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { getAuthContext, type AuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { assertPlanCapacity, PlanLimitError, withTenantCapacityLock } from "@/lib/plan-limits";
import { loadOffers } from "@/lib/ai/matching";
import { discoveryTemplates } from "@/lib/ai/industry-store";
import {
  evidenceKinds,
  companyKey,
  evidenceInput,
  planSearch,
  profileInput,
  searchInput,
  type Strategy,
} from "@/lib/ai/discovery-strategy";
import { searchEvidence } from "@/lib/ai/evidence-search";
import { applyIcpsToSearch, type IcpSearchMergeInput } from "@/lib/icp";
import { isModuleAllowedForTenant } from "@/lib/module-access";
import {
  MAX_SMART_ENTRIES,
  smartFeedEntry,
} from "@/lib/ai/smart-discovery";
import {
  approveSmartEvidence,
  mergeOvertureIntoSmartRun,
  rejectSmartEvidence,
  runSmartDiscovery,
} from "@/lib/ai/smart-discovery-run";
import { validateHttpsUrl } from "@/lib/ai/safe-url";
import { resolveBusinessContext } from "@/lib/business-context";
import { TED_SEARCH_URL } from "@/lib/ted";
import { CF_SEARCH_URL } from "@/lib/contracts-finder";
import { FT_SEARCH_URL } from "@/lib/find-tender";
import { CA_OPEN_TENDERS_URL } from "@/lib/canadabuys";

export const dynamic = "force-dynamic";
const id = z.string().min(1).max(36);
const action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("website"),
    page: z.string().url().max(500),
    excerpt: z.string().trim().min(30).max(12000),
    confirm: z.literal(true),
  }),
  z.object({ action: z.literal("csv"), csv: z.string().max(100000), confirm: z.literal(true) }),
  z.object({ action: z.literal("draft"), profile: profileInput }),
  z.object({ action: z.literal("approve"), profile: profileInput, confirm: z.literal(true) }),
  z.object({ action: z.literal("evidence"), entries: z.array(evidenceInput).min(1).max(20) }),
  z.object({ action: z.literal("save"), search: searchInput, name: z.string().trim().min(1).max(100) }),
  z.object({ action: z.literal("preview"), search: searchInput }),
  z.object({ action: z.literal("search"), search: searchInput }),
  z.object({ action: z.literal("accept"), runId: id, evidenceId: id, confirm: z.literal(true) }),
  z.object({
    action: z.literal("feedback"),
    runId: id,
    evidenceId: id,
    rating: z.enum(["relevant", "irrelevant"]),
  }),
  // Smart Discovery reuses the approved profile, approved ICPs and saved feeds.
  z.object({
    action: z.literal("smart"),
    icpIds: z.array(z.string().min(1).max(36)).min(1).max(5),
    location: z.string().trim().max(120).optional(),
    limit: z.number().int().min(1).max(20).default(5),
    marketScope: z.enum(["domestic", "international", "both"]).default("domestic"),
    opportunityTypes: z
      .array(z.enum(["all", "direct", "freelance", "government", "contract", "website", "international"]))
      .max(7)
      .default([]),
    entries: z.array(smartFeedEntry).max(MAX_SMART_ENTRIES).default([]),
    overtureJobId: id.optional(),
    overtureJobIds: z.array(id).max(3).optional(),
    /** Intentional Retry: reprocess through the current qualification
     * pipeline. Raw retrieval caching is unchanged (the Overture job is
     * reused); only the final qualification result is recomputed. */
    retry: z.boolean().optional().default(false),
  }),
  z.object({
    action: z.literal("smart-overture-merge"),
    runId: id,
    overtureJobId: id,
    confirm: z.literal(true),
  }),
  z.object({
    action: z.literal("feed-save"),
    url: z.string().trim().url().max(1000),
    name: z.string().trim().min(1).max(200).optional(),
    authorized: z.literal(true),
  }),
  z.object({ action: z.literal("feed-revoke"), feedId: id, confirm: z.literal(true) }),
  z.object({
    action: z.literal("approve-evidence"),
    runId: id,
    draftId: id,
    values: z.record(z.string(), z.unknown()).default({}),
    confirm: z.literal(true),
  }),
  z.object({
    action: z.literal("reject-evidence"),
    runId: id,
    draftId: id,
    note: z.string().trim().max(300).optional(),
    confirm: z.literal(true),
  }),
]);
const json = (value: unknown) => NextResponse.json(value, { headers: { "Cache-Control": "no-store" } });
const fail = (message: string, status = 400) => NextResponse.json({ error: { message } }, { status });
const owner = (ctx: AuthContext) => ctx.role === "COMPANY_OWNER";
const sourceQuery = (tenantId: string, sourceType: string) => ({
  where: { tenantId, sourceType },
  orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
});
const readProfile = async (tenantId: string) =>
  (
    await prisma.researchSource.findFirst({
      ...sourceQuery(tenantId, "discovery_profile"),
      where: { tenantId, sourceType: "discovery_profile", approved: true },
    })
  )?.config as unknown as Strategy | undefined;

/**
 * Approved ICP profiles for a tenant, limited to products in the approved
 * catalogue. Returns null when any requested id is unknown, unapproved or from
 * another tenant.
 */
async function loadApprovedIcps(
  tenantId: string,
  requested: string[],
  catalogue: string[]
): Promise<IcpSearchMergeInput[] | null> {
  const ids = Array.from(new Set(requested));
  const [rows, links] = await Promise.all([
    prisma.idealCustomerProfile.findMany({
      where: { tenantId, id: { in: ids }, status: "approved" },
      select: {
        id: true, name: true, version: true, targetIndustries: true, locations: true,
        positiveKeywords: true, negativeKeywords: true, scoreThreshold: true,
      },
    }),
    prisma.iCPProduct.findMany({
      where: { tenantId, icpId: { in: ids } },
      select: { icpId: true, productName: true },
    }),
  ]);
  if (rows.length !== ids.length) return null;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    version: row.version,
    targetIndustries: Array.isArray(row.targetIndustries) ? row.targetIndustries.map(String) : [],
    locations: Array.isArray(row.locations) ? (row.locations as any[]) : [],
    positiveKeywords: Array.isArray(row.positiveKeywords) ? row.positiveKeywords.map(String) : [],
    negativeKeywords: Array.isArray(row.negativeKeywords) ? row.negativeKeywords.map(String) : [],
    scoreThreshold: row.scoreThreshold ?? undefined,
    products: links
      .filter((link) => link.icpId === row.id)
      .map((link) => link.productName)
      .filter((product) => catalogue.includes(product)),
  }));
}
const asJson = (obj: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(obj));
const availableOffers = (profile: Parameters<typeof loadOffers>[0]) =>
  loadOffers(profile).filter((o) => o.offerType !== "property" || !!o.description);
const validateContext = (ctx: AuthContext, write = false) =>
  authorizeTenant(ctx, {
    module: "research",
    permission: write ? "leads:write" : "leads:read",
    activeSubscription: write,
  }) ?? (!ctx.tenantId || ctx.tenantSlug === "platform" ? fail("Select a company workspace.", 403) : null);

export async function GET() {
  const ctx = await getAuthContext();
  const denied = validateContext(ctx);
  if (denied) return denied;
  const tenantId = ctx.tenantId!;
  const [company, templates, profile, draft, plans, count, runs, campaigns, ratings, feedRows] =
    await Promise.all([
    prisma.companyProfile.findUnique({ where: { tenantId } }),
    discoveryTemplates(),
    readProfile(tenantId),
    owner(ctx)
      ? prisma.researchSource.findFirst({
          where: { tenantId, sourceType: { in: ["discovery_draft", "discovery_profile"] } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : null,
    prisma.researchSource.findMany({ ...sourceQuery(tenantId, "discovery_plan"), take: 25 }),
    prisma.researchSource.count({ where: { tenantId, sourceType: "discovery_evidence", approved: true } }),
    prisma.researchRun.findMany({
      where: { tenantId, discoveryType: "evidence_review" },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:read" })
      ? []
      : prisma.campaign.findMany({
          where: { tenantId, status: "draft" },
          select: { id: true, name: true },
          take: 100,
        }),
    prisma.researchSource.findMany({
      ...sourceQuery(tenantId, "discovery_feedback"),
      take: 200,
      select: { config: true },
    }),
    prisma.researchSource.findMany({
      where: { tenantId, sourceType: "discovery_feed", approved: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      select: { id: true, name: true, url: true, config: true, createdAt: true },
    }),
  ]);
  const feedback: Record<string, { relevant: number; irrelevant: number }> = {};
  const seen = new Set<string>();
  for (const row of ratings) {
    const r = row.config as {
      actor: string;
      evidenceId: string;
      runId: string;
      rating: "relevant" | "irrelevant";
    };
    const key = [r.actor, r.evidenceId, r.runId].join("/");
    const results = runs.find((run) => run.id === r.runId)?.results;
    if (seen.has(key) || !Array.isArray(results)) continue;
    const hit = results.find((item) => (item as { id: string })?.id === r.evidenceId) as
      { kind: string } | undefined;
    if (!hit) continue;
    seen.add(key);
    (feedback[hit.kind] ??= { relevant: 0, irrelevant: 0 })[r.rating]++;
  }
  return json({
    owner: owner(ctx),
    scope: tenantId,
    feedback,
    website: owner(ctx) ? company?.website : undefined,
    industry: canonicalIndustry(company?.industry),
    templates: templates.filter((t) => t.enabled),
    offers: availableOffers(company).map((o) => o.name),
    profile,
    draft: draft?.sourceType === "discovery_draft" ? draft.config : undefined,
    plans: plans.map((p) => ({ id: p.id, name: p.name, search: p.config })),
    count,
    runs,
    campaigns,
    feeds: feedRows.map((feed) => ({
      id: feed.id,
      name: feed.name,
      url: feed.url,
      createdAt: feed.createdAt,
      authorizedBy: (feed.config as { authorizedBy?: string } | null)?.authorizedBy ?? null,
      authorizedAt: (feed.config as { authorizedAt?: string } | null)?.authorizedAt ?? null,
    })),
  });
}

export async function POST(req: Request) {
  const ctx = await getAuthContext();
  const denied = validateContext(ctx, true);
  if (denied) return denied;
  const tenantId = ctx.tenantId!;
  const limit = await checkSharedRateLimit(
    ["discovery:" + tenantId, "discovery-user:" + ctx.userId],
    30,
    60000,
  );
  if (!limit.allowed) return fail("Discovery request limit reached. Retry in one minute.", 429);
  const raw = await req.json().catch(() => null);
  if (raw?.scope !== tenantId) return fail("Workspace changed. Reload before saving.", 409);
  const parsed = action.safeParse(raw);
  if (!parsed.success) return fail("Review the required fields, dates, authorization and search limits.");
  const body = parsed.data;
  const audit = (targetId: string) =>
    recordAudit({
      tenantId,
      actorId: ctx.userId,
      actorType: "user",
      category: "research",
      action: "discovery." + body.action,
      targetType: "discovery",
      targetId,
    });
  if (
    ["draft", "approve", "evidence", "csv", "website", "accept", "feed-save", "feed-revoke", "approve-evidence", "reject-evidence"].includes(
      body.action
    ) &&
    !owner(ctx)
  ) {
    return fail("Company Owner approval required.", 403);
  }
  try {
    if (body.action === "website") {
      const allowed = authorizeTenant(ctx, { module: "company", permission: "settings:write" });
      if (allowed) return allowed;
      const company = await prisma.companyProfile.findUnique({ where: { tenantId } });
      const template = (await discoveryTemplates()).find(
        (t) => t.enabled && t.industry === canonicalIndustry(company?.industry),
      );
      if (!company?.website || !template) return fail("Set the company website and industry first.");
      try {
        return json(
          reviewWebsite(
            company.website,
            body.page,
            body.excerpt,
            availableOffers(company).map((o) => o.name),
            template.signals,
          ),
        );
      } catch {
        return fail("Use an HTTPS page from the registered website without parameters.");
      }
    }
    if (body.action === "draft" || body.action === "approve") {
      const allowed = authorizeTenant(ctx, { module: "company", permission: "settings:write" });
      if (allowed) return allowed;
      const [company, templates] = await Promise.all([
        prisma.companyProfile.findUnique({ where: { tenantId } }),
        discoveryTemplates(),
      ]);
      const template = templates.find((t) => t.industry === body.profile.industry && t.enabled);
      if (!template || !company)
        return fail("Complete your company profile and choose an enabled template.");
      if (canonicalIndustry(company.industry) !== template.industry)
        return fail("Choose the company's registered industry.");
      if (
        body.profile.sources?.some((k) => !template.sources?.includes(k) && !!template.sources) ||
        body.profile.icps?.some((icp) => !body.profile.products.includes(icp.product)) ||
        new Set(body.profile.icps?.map((i) => i.product)).size !== (body.profile.icps?.length ?? 0)
      )
        return fail("Review the selected products and allowed sources.");
      const offers = availableOffers(company).filter((o) => body.profile.products.includes(o.name));
      if (
        offers.length !== body.profile.products.length ||
        new Set(offers.map((o) => o.name)).size !== offers.length ||
        new Set(body.profile.products).size !== offers.length
      )
        return fail("Choose active, unique catalogue entries.");
      if (body.profile.scheduled && !template.modes.includes("requirement"))
        return fail("Scheduled evidence review requires requirement mode.");
      const previous = await readProfile(tenantId);
      if (previous?.version !== raw.version)
        return fail("The approved profile changed. Refresh before saving.", 409);
      const approved = body.action === "approve";
      const source = await prisma.researchSource.create({
        data: {
          tenantId,
          sourceType: approved ? "discovery_profile" : "discovery_draft",
          approved,
          name: template.name,
          config: asJson({
            ...body.profile,
            template,
            offers,
            version: randomUUID(),
            approvedBy: approved ? ctx.userId : null,
          }),
        },
      });
      await audit(source.id);
      return json({ ok: true, approved });
    }
    if (body.action === "feed-save" || body.action === "feed-revoke") {
      if (body.action === "feed-save") {
        let url: string;
        try {
          url = validateHttpsUrl(body.url).href;
        } catch (error) {
          return fail(error instanceof Error ? error.message : "Use a public HTTPS feed URL.");
        }
        const existing = await prisma.researchSource.findFirst({
          where: { tenantId, sourceType: "discovery_feed", approved: true, url },
        });
        if (existing) return json({ id: existing.id, name: existing.name, url: existing.url, existing: true });
        const saved = await prisma.researchSource.create({
          data: {
            tenantId,
            name: body.name ?? new URL(url).hostname,
            sourceType: "discovery_feed",
            url,
            approved: true,
            config: asJson({
              authorizedBy: ctx.userId,
              authorizedAt: new Date().toISOString(),
              termsConfirmed: true,
            }),
          },
        });
        await audit(saved.id);
        return json({ id: saved.id, name: saved.name, url: saved.url });
      }
      const feed = await prisma.researchSource.findFirst({
        where: { tenantId, id: body.feedId, sourceType: "discovery_feed" },
      });
      if (!feed) return fail("Unknown authorized feed.", 404);
      await prisma.researchSource.update({
        where: { id: feed.id },
        data: {
          approved: false,
          config: asJson({
            ...((feed.config as Record<string, unknown> | null) ?? {}),
            revokedBy: ctx.userId,
            revokedAt: new Date().toISOString(),
          }),
        },
      });
      await audit(feed.id);
      return json({ ok: true, revoked: feed.id });
    }
    const profile = await readProfile(tenantId);
    if (!profile) return fail("Approve the discovery profile first.", 409);
    const current = (await discoveryTemplates()).find((t) => t.industry === profile.industry);
    if (!current?.enabled) return fail("Industry disabled. Contact the platform administrator.", 403);
    const company = await prisma.companyProfile.findUnique({ where: { tenantId } });
    if (
      raw.version !== profile.version ||
      canonicalIndustry(company?.industry) !== profile.industry ||
      profile.products.some((name) => !availableOffers(company).some((o) => o.name === name))
    )
      return fail("Profile changed. Review the company catalogue and refresh.", 409);
    const permitted = (profile.template.sources ?? [...evidenceKinds]).filter(
      (k) =>
        (!current.sources || current.sources.includes(k)) &&
        (!profile.sources || profile.sources.includes(k)),
    );
    if (!permitted.length) return fail("No permitted sources.", 403);
    profile.sources = permitted;
    profile.template.modes = profile.template.modes.filter((m) => current.modes.includes(m));
    if (body.action === "evidence" || body.action === "csv") {
      let entries;
      try {
        entries = body.action === "csv" ? parseEvidenceCSV(body.csv) : body.entries;
      } catch {
        return fail("Check CSV headings, quoting, dates, booleans and required evidence. Limit 20 rows.");
      }
      if (
        entries.some((row) => !permitted.includes(row.kind) || (row.imported && !permitted.includes("csv")))
      )
        return fail("Evidence type disabled.", 403);
      if (
        entries.some((row) => Object.keys(row.attributes).some((k) => !profile.template.fields.includes(k)))
      ) {
        return fail("Unsupported field for this profile.");
      }
      const rows = await prisma.$transaction(
        entries.map((entry) =>
          prisma.researchSource.create({
            data: {
              tenantId,
              sourceType: "discovery_evidence",
              approved: true,
              name: entry.company,
              url: entry.url,
              config: asJson({ ...entry, reviewedBy: ctx.userId, version: profile.version }),
            },
            select: { id: true },
          }),
        ),
      );
      await audit(rows[0].id);
      return json({ count: rows.length });
    }
    if (body.action === "accept" || body.action === "feedback") {
      const run = await prisma.researchRun.findFirst({
        where: { tenantId, id: body.runId, discoveryType: "evidence_review", status: "completed" },
      });
      const criteria = run?.criteria as { version?: string; search?: unknown } | null;
      if (
        !run ||
        !Array.isArray(run.results) ||
        criteria?.version !== profile.version ||
        !run.results.some(
          (r) => r && typeof r === "object" && !Array.isArray(r) && r.id === body.evidenceId,
        )
      ) {
        return fail("Run unavailable or approval changed. Search again.", 409);
      }
      if (body.action === "feedback") {
        const feedback = await prisma.researchSource.create({
          data: {
            tenantId,
            sourceType: "discovery_feedback",
            approved: false,
            name: body.rating,
            config: { ...body, actor: ctx.userId },
          },
        });
        await audit(feedback.id);
        return json({ ok: true });
      }
      if (run.results.some(r=>r && typeof r==="object" && !Array.isArray(r) && r.id===body.evidenceId && r.existingLead)) return fail("This enquiry is already in CRM.",409);
      const leadDenied = authorizeTenant(ctx, { module: "leads", permission: "leads:write" });
      if (leadDenied) return leadDenied;
      const search = searchInput.parse(criteria.search);
      if (search.campaignId) {
        const blocked = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:write" });
        if (blocked) return blocked;
      }
      const accepted = await withTenantCapacityLock(tenantId, async (tx) => {
        await tx.$queryRaw`SELECT id FROM Tenant WHERE id=${tenantId} FOR UPDATE`;
        const entry = await tx.researchSource.findFirst({
          where: { tenantId, id: body.evidenceId, sourceType: "discovery_evidence", approved: true },
        });
        if (!entry) return null;
        const evidence = evidenceInput.parse(entry.config);
        const existing = await tx.lead.findMany({
          where: { tenantId },
          select: { company: true, sourceUrl: true },
          take: 5001,
        });
        if (existing.length > 5000) return null;
        const result = searchEvidence(profile, search, [{ id: entry.id, row: evidence }], existing);
        const item = result.matches[0];
        if (!item || !companyKey(item.company)) return null;
        if (search.campaignId) {
          const draft = await tx.campaign.findFirst({
            where: { tenantId, id: search.campaignId, status: "draft" },
          });
          if (
            !draft ||
            draft.updatedAt.toISOString() !== (criteria as { campaignVersion?: string }).campaignVersion
          )
            return null;
        }
        const currentProfile = await tx.researchSource.findFirst({
          ...sourceQuery(tenantId, "discovery_profile"),
          where: { tenantId, sourceType: "discovery_profile", approved: true },
        });
        if ((currentProfile?.config as { version?: string })?.version !== profile.version) return null;
        await assertPlanCapacity(tx, tenantId, "maxLeads");
        const changed = await tx.researchRun.updateMany({
          where: { id: run.id, tenantId, createdCount: { lt: result.diagnostics.maxAccepted } },
          data: { createdCount: { increment: 1 } },
        });
        if (!changed.count) return null;
        const lead = await tx.lead.create({
          data: {
            tenantId,
            name: item.company,
            company: item.company,
            industry: item.industry,
            location: item.location,
            dataOrigin:
              item.kind === "inbound" ? "inbound_enquiry" : item.imported ? "csv_import" : "manual",
            verificationStatus: "needs_review",
            sourceUrl: item.url,
            sourceProvider: item.kind,
            sourcePublishedAt: item.published ? new Date(item.published) : null,
            deadline: item.deadline ? new Date(item.deadline) : null,
            discoveryType:
              item.kind === "inbound"
                ? "inbound_enquiries"
                : ["tender", "procurement"].includes(item.kind)
                  ? "govt_procurement"
                  : item.explicit
                    ? "project_requirements"
                    : "potential_businesses",
            budget: item.budget,
            observedRequirement: item.explicit ? item.evidence : null,
            inferredRequirement: item.explicit ? null : item.title,
            evidence: item.evidence,
            recommendedProduct: item.rankings[0].product,
            relevanceScore: item.score,
            score: item.score,
            controlMode: "manual",
            consentMarketing: false,
          },
        });
        await tx.leadSource.create({
          data: {
            tenantId,
            leadId: lead.id,
            sourceType: "evidence_review",
            externalId: entry.id,
            attribution: JSON.stringify({
              runId: run.id,
              version: profile.version,
              breakdown: item.breakdown,
              attributes: item.attributes,
            }),
          },
        });
        if (search.campaignId)
          await tx.campaignLead.create({
            data: { tenantId, campaignId: search.campaignId, leadId: lead.id },
          });
        return lead.id;
      });
      if (!accepted)
        return fail("Duplicate, expired evidence, unavailable draft campaign or capacity reached.", 409);
      await audit(accepted);
      return json({ leadId: accepted });
    }
    if (body.action === "smart") {
      if (!isModuleAllowedForTenant(ctx.enabledModules, "icps")) {
        return fail("ICP Profiles module is not enabled for this company.", 403);
      }
      const icps = await loadApprovedIcps(tenantId, body.icpIds, profile.products);
      if (!icps) return fail("Only approved ICP profiles can be used.", 403);
      const feedRows = await prisma.researchSource.findMany({
        where: { tenantId, sourceType: "discovery_feed", approved: true, url: { not: null } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
        select: { id: true, name: true, url: true },
      });
      const tedRequested = body.entries.some((entry) => entry.feedUrl === TED_SEARCH_URL);
      // Official procurement connectors are authorized open-data sources
      // (like TED): register them for this run when their entries are used,
      // otherwise runSmartDiscovery rightly rejects unauthenticated feeds.
      const officialFeeds = [
        ...(tedRequested
          ? [{ id: "official-ted", name: "TED (EU)", url: TED_SEARCH_URL }]
          : []),
        ...(body.entries.some((entry) => entry.feedUrl === CF_SEARCH_URL)
          ? [{ id: "official-contracts-finder", name: "Contracts Finder (UK)", url: CF_SEARCH_URL }]
          : []),
        ...(body.entries.some((entry) => entry.feedUrl === FT_SEARCH_URL)
          ? [{ id: "official-find-tender", name: "Find a Tender (UK)", url: FT_SEARCH_URL }]
          : []),
        ...(body.entries.some((entry) => entry.feedUrl === CA_OPEN_TENDERS_URL)
          ? [{ id: "official-canadabuys", name: "CanadaBuys (CA)", url: CA_OPEN_TENDERS_URL }]
          : []),
      ];
      const feeds = [
        ...feedRows.flatMap((feed) =>
          feed.url ? [{ id: feed.id, name: feed.name, url: feed.url }] : []
        ),
        ...officialFeeds,
      ];
      const businessContext = resolveBusinessContext({
        company,
        icps: icps.map((icp) => ({
          id: icp.id,
          name: icp.name ?? "Approved ICP",
          version: icp.version,
          status: "approved",
          targetIndustries: icp.targetIndustries ?? [],
          locations: icp.locations ?? [],
          positiveKeywords: icp.positiveKeywords ?? [],
          negativeKeywords: icp.negativeKeywords ?? [],
          products: icp.products ?? [],
          scoreThreshold: icp.scoreThreshold ?? null,
          companySize: null,
        })),
        sources: feeds.map((feed) => ({
          id: feed.id,
          name: feed.name,
          sourceType: "discovery_feed",
          approved: true,
          url: feed.url,
        })),
      });
      try {
        const result = await runSmartDiscovery({
          tenantId,
          actorId: ctx.userId,
          profile,
          icps,
          input: { icpIds: body.icpIds, location: body.location, limit: body.limit },
          entries: body.entries,
          feeds,
          planningSignals: businessContext.planningSignals,
          marketScope: body.marketScope,
          opportunityTypes: body.opportunityTypes,
          overtureJobId: body.overtureJobId ?? null,
          overtureJobIds: body.overtureJobIds ?? (body.overtureJobId ? [body.overtureJobId] : []),
          retry: body.retry === true,
        });
        await audit(result.runId);
        return json(result);
      } catch (error) {
        if (
          error instanceof Error &&
          /authorized for this workspace|outside approved strategy|approved offering/i.test(error.message)
        ) {
          return fail(error.message, 403);
        }
        throw error;
      }
    }
    if (body.action === "smart-overture-merge") {
      const result = await mergeOvertureIntoSmartRun({
        tenantId,
        actorId: ctx.userId,
        runId: body.runId,
        overtureJobId: body.overtureJobId,
        profile,
      });
      if (!result.ok) {
        return NextResponse.json(
          {
            error: {
              code: result.status === 404 ? "NOT_FOUND" : "CONFLICT",
              message: result.message,
            },
          },
          { status: result.status }
        );
      }
      await audit(body.runId);
      return json(result);
    }
    if (body.action === "approve-evidence" || body.action === "reject-evidence") {
      const result =
        body.action === "approve-evidence"
          ? await approveSmartEvidence({
              tenantId,
              actorId: ctx.userId,
              runId: body.runId,
              draftId: body.draftId,
              values: body.values,
              profileVersion: profile.version,
            })
          : await rejectSmartEvidence({
              tenantId,
              actorId: ctx.userId,
              runId: body.runId,
              draftId: body.draftId,
              note: body.note,
            });
      if (!result.ok) {
        return NextResponse.json(
          {
            error: {
              code: result.status === 400 ? "VALIDATION_ERROR" : "CONFLICT",
              message: result.message,
              ...("fields" in result && result.fields ? { fields: result.fields } : {}),
            },
          },
          { status: result.status }
        );
      }
      await audit(body.draftId);
      return json({
        ok: true,
        ...(body.action === "approve-evidence" && "evidenceId" in result
          ? { evidenceId: result.evidenceId }
          : {}),
      });
    }
    let search = body.search;
    let campaignVersion: string | undefined;
    // Approved standalone ICPs merge into the real search plan. Existing
    // explicit values win; the ICP version is carried into the run criteria.
    if (search.icpIds?.length) {
      // The dedicated ICP module is authoritative - no Company-module fallback.
      if (!isModuleAllowedForTenant(ctx.enabledModules, "icps")) {
        return fail("ICP Profiles module is not enabled for this company.", 403);
      }
      const icps = await loadApprovedIcps(tenantId, search.icpIds, profile.products);
      if (!icps) return fail("Only approved ICP profiles can be used.", 403);
      search = applyIcpsToSearch(icps, search) as unknown as typeof search;
    }
    if (search.campaignId) {
      const blocked = authorizeTenant(ctx, { module: "campaigns", permission: "campaigns:read" });
      if (blocked) return blocked;
      const campaign = await prisma.campaign.findFirst({
        where: { id: search.campaignId, tenantId, status: "draft" },
      });
      if (!campaign) return fail("Unknown draft campaign.");
      campaignVersion = campaign.updatedAt.toISOString();
      search = campaignSearch(search, campaign);
    }
    if(["inbound","hybrid","requirement"].includes(search.mode) && permitted.includes("inbound")){
      const blocked=authorizeTenant(ctx,{module:"leads",permission:"leads:read"});
      if(blocked) return blocked;
    }
    const plan = planSearch(profile, search);
    if (body.action === "preview") return json(plan);
    if (body.action === "save") {
      const saved = await prisma.researchSource.create({
        data: {
          tenantId,
          name: body.name,
          sourceType: "discovery_plan",
          approved: false,
          config: asJson(body.search),
        },
      });
      await audit(saved.id);
      return json({ id: saved.id });
    }
    const run = await runReview(tenantId, ctx.userId, profile, search, { campaignVersion });
    await audit(run.id);
    return json({ run });
  } catch (error) {
    if (error instanceof PlanLimitError) return fail("Plan capacity reached.", 403);
    if (
      error instanceof z.ZodError
    ) {
      // Field-level, actionable errors instead of a generic message.
      const fields = error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join(".") || "form",
        message: issue.message,
      }));
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              "Check these fields: " +
              fields.map((field) => `${field.path} (${field.message})`).join("; "),
            fields,
          },
        },
        { status: 400 }
      );
    }
    if (error instanceof Error && /strategy|approved offering|date range/.test(error.message)) {
      return fail("Check the approved profile, evidence and search options.");
    }
    return fail("Discovery could not complete. Check saved history before retrying.", 500);
  }
}
