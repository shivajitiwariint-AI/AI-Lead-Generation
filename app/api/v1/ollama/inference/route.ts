export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  buildLeadPrompt,
  isOllamaRunPurpose,
  prepareOllamaRun,
} from "@/lib/ollama-worker";

const inferenceSchema = z
  .object({
    leadId: z.string().min(1).optional(),
    prompt: z.string().min(1).max(8000).optional(),
    purpose: z.string().max(50).default("chat"),
    modelKey: z.string().max(200).optional(),
  })
  .refine((value) => Boolean(value.leadId || value.prompt), {
    message: "Provide a leadId or a prompt",
  });

/**
 * Queue an asynchronous Ollama task (research, qualification, email drafting
 * or chat) for the local worker. The result lands in LocalInferenceRun for
 * review - it is never auto-applied to a lead, and no email is sent.
 * Synchronous requests should keep using the configured Groq/Gemini
 * assignments; there is no automatic fallback to a paid provider.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const canManage =
    ctx.isSuperAdmin ||
    ctx.permissions.includes("integrations:write") ||
    ctx.permissions.includes("settings:write") ||
    ctx.role === "COMPANY_OWNER" ||
    ctx.role === "COMPANY_ADMIN";
  if (!canManage) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Only workspace admins can queue Ollama work" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "ai" });
  if (denied) return denied;

  const rl = await checkSharedRateLimit(
    [`ollama-inference:tenant:${ctx.tenantId}`, `ollama-inference:user:${ctx.userId}`],
    10,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many Ollama jobs - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const data = inferenceSchema.parse(await req.json().catch(() => ({})));
    if (!isOllamaRunPurpose(data.purpose)) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: `Unknown purpose. Use one of: research, qualification, email_drafting, chat`,
          },
        },
        { status: 400 }
      );
    }

    let prompt = data.prompt ?? "";
    let leadId: string | null = null;
    if (data.leadId) {
      const lead = await prisma.lead.findFirst({
        where: { id: data.leadId, tenantId: ctx.tenantId },
        select: {
          id: true,
          name: true,
          company: true,
          industry: true,
          location: true,
          website: true,
          requirement: true,
          observedRequirement: true,
          inferredRequirement: true,
          status: true,
          score: true,
          aiSummary: true,
        },
      });
      if (!lead) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Lead not found" } },
          { status: 404 }
        );
      }
      leadId = lead.id;
      prompt = buildLeadPrompt(lead, data.purpose);
    }

    const result = await prepareOllamaRun({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      modelKey: data.modelKey,
      prompt,
      purpose: data.purpose,
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: { code: result.code, message: result.message } },
        { status: result.httpStatus }
      );
    }

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "ollama.inference_queued",
      category: "ai",
      targetType: "local_inference_run",
      targetId: result.runId,
      metadata: { purpose: data.purpose, modelKey: result.modelKey, leadId },
    });

    return NextResponse.json({
      ok: true,
      runId: result.runId,
      modelKey: result.modelKey,
      purpose: data.purpose,
      leadId,
      status: "queued",
      note: "The result is stored for review; it is not applied to the lead automatically.",
    });
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: err.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: String(err?.message ?? "Failed") } },
      { status: 500 }
    );
  }
}
