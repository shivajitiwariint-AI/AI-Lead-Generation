export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { SafeUrlError, fetchAuthorizedSource } from "@/lib/ai/safe-url";
import { runEvidenceExtraction } from "@/lib/ai/evidence-service";

const urlSchema = z.object({
  url: z.string().trim().url().max(1000),
  authorized: z.literal(true),
  useLocalAi: z.boolean().optional(),
});

/** Retrieve an owner-authorized public HTTPS source and extract evidence facts. */
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated || !ctx.tenantId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "research", permission: "leads:read" });
  if (denied) return denied;

  // External retrieval is deliberately stricter than text extraction.
  const rl = await checkSharedRateLimit(
    [`evidence-url:tenant:${ctx.tenantId}`, `evidence-url:user:${ctx.userId}`],
    6,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many URL imports - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const body = urlSchema.parse(await req.json());
    const source = await fetchAuthorizedSource({ url: body.url, authorized: true });
    if (!source.text) {
      return NextResponse.json(
        {
          error: {
            code: "NO_TEXT",
            message:
              "No readable text was found at this URL (it may be a scanned PDF, login wall or script-only page).",
          },
          warnings: source.warnings,
          source: { finalUrl: source.finalUrl, contentType: source.contentType, bytes: source.bytes },
        },
        { status: 422 }
      );
    }
    const result = await runEvidenceExtraction({
      tenantId: ctx.tenantId,
      text: source.text,
      sourceUrl: source.finalUrl,
      useLocalAi: body.useLocalAi,
    });
    return NextResponse.json({
      ...result,
      warnings: [...source.warnings, ...result.warnings],
      source: {
        finalUrl: source.finalUrl,
        contentType: source.contentType,
        bytes: source.bytes,
        characters: source.text.length,
      },
    });
  } catch (error) {
    if (error instanceof SafeUrlError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Enter an HTTPS URL and confirm authorization." } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "URL_IMPORT_FAILED", message: "The URL could not be imported." } },
      { status: 500 }
    );
  }
}
