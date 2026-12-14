export const dynamic = "force-dynamic";

import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth-helpers";
import { authorizeTenant } from "@/lib/api-guard";
import { PlanLimitError, assertPlanCapacity, withTenantCapacityLock } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/activity";

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx.isAuthenticated) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }

  if (!ctx.permissions.includes("leads:write") && !ctx.isSuperAdmin) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Missing permission: leads:write" } },
      { status: 403 }
    );
  }
  const denied = authorizeTenant(ctx, { module: "leads", permission: "leads:write" });
  if (denied) return denied;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "No file provided" } },
        { status: 400 }
      );
    }

    if (
      !file.name.endsWith(".csv") &&
      !file.name.endsWith(".xlsx") &&
      !file.name.endsWith(".xls")
    ) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Only CSV/Excel files are allowed" } },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const text = Buffer.from(bytes).toString("utf-8");

    // Simple CSV parser
    const lines = text.split("\n").filter((l) => l.trim());
    if (lines.length < 2) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "File must have header and at least one row" } },
        { status: 400 }
      );
    }

    const headers = lines[0]
      .split(",")
      .map((h) => h.trim().replace(/"/g, ""));

    const requiredHeaders = ["name"];
    const missing = requiredHeaders.filter((h) => !headers.includes(h));
    if (missing.length > 0) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: `Missing required columns: ${missing.join(", ")}`,
          },
        },
        { status: 400 }
      );
    }

    const results: any[] = [];
    const errors: any[] = [];

    // Validate rows first, then create inside one capacity-locked transaction
    // so a large import cannot race past the plan's lead limit.
    const parsedRows: Array<{ row: any; line: number }> = [];
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(",").map((v) => v.trim().replace(/"/g, ""));
      const row: any = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] || null;
      });
      if (!row.name) {
        errors.push({ row: i + 1, error: "Name is required" });
        continue;
      }
      parsedRows.push({ row, line: i + 1 });
    }

    await withTenantCapacityLock(ctx.tenantId!, async (tx) => {
      for (const { row, line } of parsedRows) {
        try {
          await assertPlanCapacity(tx, ctx.tenantId!, "maxLeads");
        } catch (err: any) {
          errors.push({ row: line, error: err.message ?? "Lead limit reached" });
          break;
        }
        try {
          const lead = await tx.lead.create({
            data: {
              tenantId: ctx.tenantId!,
              name: row.name,
              email: row.email || null,
              phone: row.phone || null,
              company: row.company || null,
              status: "new",
              sourceId: null,
              ownerId: ctx.userId,
              dataOrigin: "csv_import",
              verificationStatus: "unverified",
              discoveryType: "manual_imported",
            },
          });
          results.push(lead);
        } catch (err: any) {
          errors.push({ row: line, error: err.message });
        }
      }
    });

    await recordAudit({
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      actorType: "user",
      action: "lead.imported",
      category: "lead",
      targetType: "lead",
      targetId: null,
      metadata: { imported: results.length, failed: errors.length, file: file.name },
    });

    return NextResponse.json({
      imported: results.length,
      errors: errors.length,
      details: errors,
    });
  } catch (error: any) {
    logger.error("Import error:", error);
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: "Import failed" } },
      { status: 500 }
    );
  }
}
