export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { resolveBusinessContext } from "@/lib/business-context";
import { prepareProposal, type ProposalDraft } from "@/lib/ai/proposal";

const bodySchema = z
  .object({
    runId: z.string().min(1).max(36),
    candidateId: z.string().min(1).max(36),
  })
  .strict();

/**
 * POST /api/v1/research/proposals
 *
 * Prepares a deterministic, source-grounded proposal draft for one
 * APPROVED (or in-CRM) Smart candidate. Nothing is submitted, sent or
 * persisted - the draft is returned for human editing and approval.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, {
    module: "research",
    permission: "leads:write",
    activeSubscription: true,
  });
  if (denied) return denied;
  if (ctx.tenantSlug === "platform") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Select a company workspace." } },
      { status: 403 }
    );
  }

  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await req.json());
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Provide runId and candidateId." } },
      { status: 400 }
    );
  }

  const run = await prisma.researchRun.findFirst({
    where: { tenantId: ctx.tenantId, id: input.runId, discoveryType: "evidence_review" },
    select: { id: true, results: true },
  });
  if (!run) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Discovery run not found." } },
      { status: 404 }
    );
  }
  const results = Array.isArray(run.results) ? (run.results as Array<Record<string, any>>) : [];
  const candidate = results.find((item) => item.id === input.candidateId);
  if (!candidate) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Candidate not found in this run." } },
      { status: 404 }
    );
  }
  if (candidate.reviewStatus !== "approved" && candidate.reviewStatus !== "in_crm") {
    return NextResponse.json(
      {
        error: {
          code: "CONFLICT",
          message: "Approve the evidence before preparing a proposal draft.",
        },
      },
      { status: 409 }
    );
  }

  const company = await prisma.companyProfile.findUnique({
    where: { tenantId: ctx.tenantId },
  });
  const context = resolveBusinessContext({ company, icps: [], sources: [] });
  const draft: ProposalDraft = prepareProposal(
    {
      buyer: String(candidate.company ?? ""),
      title: String(candidate.title ?? ""),
      requirement: String(candidate.evidence ?? ""),
      sourceUrl: String(candidate.url ?? ""),
      product: candidate.rankings?.[0]?.product,
      location: candidate.location ?? undefined,
      deadline: candidate.deadline,
      budget: candidate.budget,
      eligibility: candidate.eligibility,
      contactChannel: candidate.contactChannel,
      matchedReasons: Array.isArray(candidate.reasons) ? candidate.reasons : [],
      missing: Array.isArray(candidate.missing) ? candidate.missing : [],
    },
    context
  );

  await recordAudit({
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorType: "user",
    action: "proposal.prepared",
    category: "research",
    targetType: "research_run",
    targetId: run.id,
    metadata: { candidateId: candidate.id, capabilities: draft.capabilities.map((c) => c.name) },
  });

  return NextResponse.json(
    { proposal: draft, runId: run.id, candidateId: candidate.id },
    { headers: { "Cache-Control": "no-store" } }
  );
}
