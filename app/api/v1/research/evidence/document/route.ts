export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import {
  DocumentError,
  MAX_DOCUMENT_BYTES,
  extractDocumentText,
} from "@/lib/ai/document-text";
import { runEvidenceExtraction } from "@/lib/ai/evidence-service";

/** Parse PDF/DOCX/TXT uploads into text, then reuse the paste extraction pipeline. */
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
    [`evidence-document:tenant:${ctx.tenantId}`, `evidence-document:user:${ctx.userId}`],
    12,
    60 * 1000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT", message: "Too many document imports - wait a minute." } },
      { status: 429 }
    );
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_DOCUMENT_BYTES + 512 * 1024) {
    return NextResponse.json(
      { error: { code: "TOO_LARGE", message: "Documents must be 5 MB or smaller." } },
      { status: 413 }
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Choose a PDF, DOCX or TXT file." } },
        { status: 400 }
      );
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      return NextResponse.json(
        { error: { code: "TOO_LARGE", message: "Documents must be 5 MB or smaller." } },
        { status: 413 }
      );
    }
    if (form.get("confirm") !== "true") {
      return NextResponse.json(
        {
          error: {
            code: "AUTHORIZATION_REQUIRED",
            message: "Confirm you are authorized to process this document.",
          },
        },
        { status: 403 }
      );
    }
    const document = extractDocumentText({
      bytes: Buffer.from(await file.arrayBuffer()),
      filename: file.name || "upload",
      mime: file.type || null,
    });
    if (!document.text) {
      return NextResponse.json(
        {
          error: {
            code: "NO_TEXT",
            message: "No readable text was found in this document.",
          },
          warnings: document.warnings,
          format: document.format,
        },
        { status: 422 }
      );
    }
    const result = await runEvidenceExtraction({
      tenantId: ctx.tenantId,
      text: document.text,
      useLocalAi: form.get("useLocalAi") === "true",
    });
    return NextResponse.json({
      ...result,
      warnings: [...document.warnings, ...result.warnings],
      document: {
        name: file.name,
        format: document.format,
        bytes: file.size,
        characters: document.text.length,
      },
    });
  } catch (error) {
    if (error instanceof DocumentError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: 422 }
      );
    }
    return NextResponse.json(
      { error: { code: "DOCUMENT_FAILED", message: "The document could not be processed." } },
      { status: 500 }
    );
  }
}
