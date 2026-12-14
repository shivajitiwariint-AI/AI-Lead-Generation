import { freeOnly, costBlock } from "@/lib/ai/discovery-policy";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/encryption";
import { getDataSourceDefinition } from "@/lib/data-sources";
import { probeDataSource, type DataSourceProbeResult } from "@/lib/data-source-health";
import { recordAudit } from "@/lib/activity";
import { logger } from "@/lib/logger";

/**
 * Run and persist a connectivity test for one provider at one scope
 * (the platform/global key or one company's key). The effective key is the
 * company override when one exists, else the global key, else the env key.
 * Results never include the secret; only the sanitized probe result is stored.
 */
export async function testDataSourceScope(params: {
  providerKey: string;
  scopeTenantId: string; // "platform" or a company id
  actorId?: string | null;
}): Promise<DataSourceProbeResult> {
  if (params.providerKey !== "google_places" && await freeOnly(params.scopeTenantId)) throw new Error(costBlock);
  const definition = getDataSourceDefinition(params.providerKey);
  if (!definition) throw new Error("Unknown data source");

  const rows = await prisma.dataSourceCredential.findMany({
    where: {
      providerKey: params.providerKey,
      tenantId: { in: [params.scopeTenantId, "platform"] },
    },
    orderBy: { tenantId: "asc" },
  });
  const ownRow = rows.find((r) => r.tenantId === params.scopeTenantId) ?? null;
  const platformRow = rows.find((r) => r.tenantId === "platform") ?? null;
  const effectiveRow = ownRow ?? platformRow;

  let secret: string | null = null;
  let secondary: string | null = null;
  let origin: "scope" | "platform" | "env" | "none" = "none";

  if (effectiveRow && !effectiveRow.enabled) throw new Error("This source is disabled for this scope.");
  if (effectiveRow) {
    secret = decryptSecret(effectiveRow.encryptedSecret);
    secondary = effectiveRow.encryptedSecondary
      ? decryptSecret(effectiveRow.encryptedSecondary)
      : null;
    origin = effectiveRow.tenantId === "platform" ? "platform" : "scope";
  } else {
    secret = process.env[definition.env]?.trim() || null;
    secondary = definition.secondaryEnv
      ? process.env[definition.secondaryEnv]?.trim() || null
      : null;
    origin = secret || secondary ? "env" : "none";
  }

  const result = await probeDataSource({ providerKey: params.providerKey, secret, secondary });

  if (effectiveRow) {
    await prisma.dataSourceCredential.update({
      where: { id: effectiveRow.id, keyVersion:effectiveRow.keyVersion, enabled:true },
      data: {
        lastTestStatus: result.status,
        lastTestAt: new Date(result.testedAt),
        lastTestResult: result as any,
        ...(result.status === "CONNECTED"
          ? { lastSuccessAt: new Date(result.testedAt) }
          : {}),
      },
    });
  }

  await recordAudit({
    tenantId: params.scopeTenantId === "platform" ? null : params.scopeTenantId,
    actorId: params.actorId ?? null,
    actorType: "user",
    action: "data_source_tested",
    category: "config",
    targetType: "data_source",
    targetId: params.providerKey,
    metadata: {
      providerKey: params.providerKey,
      scope: params.scopeTenantId,
      keyOrigin: origin,
      status: result.status,
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      persisted: Boolean(effectiveRow),
    },
  });

  logger.info("data source tested", {
    providerKey: params.providerKey,
    scope: params.scopeTenantId,
    keyOrigin: origin,
    status: result.status,
    httpStatus: result.httpStatus,
    latencyMs: result.latencyMs,
  });

  return result;
}
