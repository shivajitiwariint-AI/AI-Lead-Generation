export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { envCredentialFor, PLATFORM_SCOPE } from "@/lib/ai/credentials";

const providerSchema = z.object({
  providerKey: z.enum([
    "anthropic",
    "google_gemini",
    "xai_grok",
    "ollama",
    "openai",
    "groq",
  ]),
  displayName: z.string().min(1),
  enabled: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const requestedScope = req.nextUrl.searchParams.get("tenantId")?.trim();
    const scope = requestedScope && requestedScope !== "platform" ? requestedScope : PLATFORM_SCOPE;
    if (scope !== PLATFORM_SCOPE) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: scope },
        select: { id: true },
      });
      if (!tenant) {
        return NextResponse.json(
          { error: { code: "VALIDATION_ERROR", message: "Unknown company scope" } },
          { status: 400 }
        );
      }
    }

    const [providers, results] = await Promise.all([
      prisma.aIProvider.findMany({ orderBy: [{ displayName: "asc" }] }),
      prisma.aITestResult.findMany({ where: { tenantId: scope } }),
    ]);

    // Fetch models and credentials separately for each provider
    const providersWithDetails = await Promise.all(
      providers.map(async (provider) => {
        const models = await prisma.aIModel.findMany({
          where: { providerId: provider.id, enabled: true },
          select: {
            id: true,
            modelKey: true,
            displayName: true,
            enabled: true,
          },
        });
        const [platformCredential, companyCredential] = await Promise.all([
          prisma.aICredential.findUnique({
            where: {
              tenantId_providerId: {
                tenantId: PLATFORM_SCOPE,
                providerId: provider.id,
              },
            },
            select: { id: true, enabled: true },
          }),
          scope === PLATFORM_SCOPE
            ? Promise.resolve(null)
            : prisma.aICredential.findUnique({
                where: {
                  tenantId_providerId: { tenantId: scope, providerId: provider.id },
                },
                select: { id: true, enabled: true },
              }),
        ]);
        const credentialSource =
          companyCredential?.enabled
            ? "company"
            : platformCredential?.enabled
              ? "platform"
              : envCredentialFor(provider.providerKey)
                ? "environment"
                : "none";
        return {
          ...provider,
          models,
          globalKeyConfigured: Boolean(platformCredential || envCredentialFor(provider.providerKey)),
          credentialSource,
          testResult:
            results.find((r) => r.targetType === "provider" && r.targetId === provider.id) ?? null,
          modelTestResults: results.filter(
            (r) => r.targetType === "model" && r.providerId === provider.id
          ),
          _count: { credentials: platformCredential ? 1 : 0 },
        };
      })
    );

    return NextResponse.json(providersWithDetails);
  } catch (error: any) {
    if (error.message === "Forbidden: insufficient role") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Super admin access required" } },
        { status: 403 }
      );
    }
    if (error.message === "Unauthenticated") {
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSuperAdmin();
    const body = await req.json();
    const data = providerSchema.parse(body);

    const existing = await prisma.aIProvider.findUnique({
      where: { providerKey: data.providerKey },
    });
    if (existing) {
      return NextResponse.json(
        { error: { code: "CONFLICT", message: "Provider already exists" } },
        { status: 409 }
      );
    }

    const provider = await prisma.aIProvider.create({
      data: {
        providerKey: data.providerKey,
        displayName: data.displayName,
        enabled: data.enabled,
      },
    });

    return NextResponse.json(provider, { status: 201 });
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message } },
        { status: 400 }
      );
    }
    if (error.message === "Forbidden: insufficient role") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Super admin access required" } },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    );
  }
}
