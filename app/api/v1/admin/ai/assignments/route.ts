export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

import { MODULE_KEYS, effectiveAssignment } from "@/lib/ai/assignments";
import { InvalidAssignment, saveAssignments, scopeSchema, validAssignmentScope } from "@/lib/ai/assignment-store";

function failure(error: unknown) {
  if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof InvalidAssignment) {
    const message = error instanceof InvalidAssignment ? error.message : "Check the assignment, scope and bulk selection.";
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message } }, { status: 400 });
  }
  if (error instanceof Error && /Forbidden|Unauthorized/.test(error.message)) {
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "Super admin access required" } }, { status: 403 });
  }
  return NextResponse.json({ error: { code: "SERVER_ERROR", message: "Could not process assignments." } }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const requested = req.nextUrl.searchParams.get("tenantId");
    const scope = scopeSchema.parse(requested);
    if (scope && !await validAssignmentScope(scope)) throw new InvalidAssignment("Company not found.");
    const rows = await prisma.aIModuleAssignment.findMany({
      where: scope ? { OR: [{ tenantId: scope }, { tenantId: "platform" }, { tenantId: null }] } : {},
      orderBy: [{ moduleKey: "asc" }, { updatedAt: "desc" }, { id: "asc" }],
    });
    const assignments = scope ? MODULE_KEYS.flatMap(key => {
      const row = effectiveAssignment(rows, key, scope);
      return row ? [row] : [];
    }) : rows;
    // Fetch model and provider details separately
    const assignmentsWithDetails = await Promise.all(
      assignments.map(async (assignment) => {
        const model = await prisma.aIModel.findUnique({
          where: { id: assignment.modelId },
        });
        const provider = model
          ? await prisma.aIProvider.findUnique({
              where: { id: model.providerId },
              select: { providerKey: true, displayName: true },
            })
          : null;
        const fallbackModel = assignment.fallbackModelId
          ? await prisma.aIModel.findUnique({
              where: { id: assignment.fallbackModelId },
              select: {
                id: true,
                modelKey: true,
                displayName: true,
                providerId: true,
              },
            })
          : null;
        const fallbackProvider = fallbackModel
          ? await prisma.aIProvider.findUnique({
              where: { id: fallbackModel.providerId },
              select: { providerKey: true, displayName: true },
            })
          : null;

        return {
          ...assignment,
          model: model
            ? {
                id: model.id,
                modelKey: model.modelKey,
                displayName: model.displayName,
                providerKey: provider?.providerKey ?? "",
                providerDisplayName: provider?.displayName ?? "",
              }
            : null,
          fallbackModel: fallbackModel
            ? {
                id: fallbackModel.id,
                modelKey: fallbackModel.modelKey,
                displayName: fallbackModel.displayName,
                providerKey: fallbackProvider?.providerKey ?? "",
                providerDisplayName: fallbackProvider?.displayName ?? "",
              }
            : null,
        };
      })
    );

    return NextResponse.json(assignmentsWithDetails, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireSuperAdmin();
    return NextResponse.json(await saveAssignments(await req.json()));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const { tenantId, moduleKey } = z.object({
      tenantId: z.string().trim().min(1).max(36),
      moduleKey: z.enum(MODULE_KEYS),
    }).parse(await req.json());
    if (tenantId === "platform" || !await validAssignmentScope(tenantId)) {
      throw new InvalidAssignment("Select a company override.");
    }
    const result = await prisma.aIModuleAssignment.deleteMany({ where: { tenantId, moduleKey } });
    return NextResponse.json(result);
  } catch (error) {
    return failure(error);
  }
}
