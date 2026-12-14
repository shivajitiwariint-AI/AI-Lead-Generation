export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { runEvidenceExtraction } from "@/lib/ai/evidence-service";

const extractSchema = z.object({
  // Pasted requirement / RFP / tender text. No HTML is executed here.
  text: z.string().trim().min(20).max(50_000),
  // Only stored as the evidence source - this endpoint never fetches it.
  sourceUrl: z
    .string()
    .url()
    .max(500)
    .refine((value) => value.startsWith("https://"), "An HTTPS source is required")
    .optional(),
  // Optional local Ollama pass; falls back to deterministic extraction.
  useLocalAi: z.boolean().optional(),
});

/**
 * Evidence auto-fill for the Evidence Search form.
 *
 * Returns extracted fields with excerpts and a classification
 * (verified_source | inferred | missing | conflict). It never certifies source
 * authorization and never approves evidence - both remain manual.
 */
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

  const rl = await checkSharedRateLimit(
    [`evidence-extract:tenant:${ctx.tenantId}`, `evidence-extract:user:${ctx.userId}`],
    30,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many extractions - wait a minute." } },
      { status: 429 }
    );
  }

  try {
    const data = extractSchema.parse(await req.json());
    const result = await runEvidenceExtraction({
      tenantId: ctx.tenantId,
      text: data.text,
      sourceUrl: data.sourceUrl,
      useLocalAi: data.useLocalAi,
    });
    return NextResponse.json(result);
  } catch (err: any) {
    if (err?.name === "ZodError") {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: err.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
          },
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Could not extract evidence." } },
      { status: 500 }
    );
  }
}
