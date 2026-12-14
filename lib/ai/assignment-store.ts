import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { MODULE_KEYS } from "./assignments";
import { isChatCapable, isEmbeddingCapable } from "./model-capabilities";

const id = z.string().trim().min(1).max(36);
export const scopeSchema = id.nullable();
export const assignmentSchema = z.object({
  bulk: z.boolean().optional(),
  assignments: z.array(z.object({
    moduleKey: z.enum(MODULE_KEYS),
    modelId: id,
    fallbackModelId: id.nullable().optional(),
    tenantId: scopeSchema,
  })).min(1).max(MODULE_KEYS.length),
}).refine(({ assignments: rows, bulk }) =>
  (rows.length === 1 || bulk === true) &&
  rows.every(row => row.tenantId === rows[0].tenantId && row.modelId !== row.fallbackModelId) &&
  new Set(rows.map(row => row.moduleKey)).size === rows.length,
  "Choose distinct models and unique modules in a single scope. Confirm bulk updates explicitly."
);

export async function validAssignmentScope(scope: string) {
  return scope === "platform" || Boolean(await prisma.tenant.findFirst({
    where: { id: scope, slug: { not: "platform" } }, select: { id: true },
  }));
}

export class InvalidAssignment extends Error {}

export async function saveAssignments(input: unknown) {
  const { assignments } = assignmentSchema.parse(input);
  const scope = assignments[0].tenantId ?? "platform";
  if (!await validAssignmentScope(scope)) throw new InvalidAssignment("Company not found.");
  const ids = Array.from(new Set(assignments.flatMap(row =>
    row.fallbackModelId ? [row.modelId, row.fallbackModelId] : [row.modelId])));
  const models = await prisma.aIModel.findMany({
    where: { id: { in: ids }, enabled: true },
    select: { id: true, providerId: true, modelKey: true, capabilities: true },
  });
  const [providers, disabled] = await Promise.all([
    prisma.aIProvider.findMany({
      where: { id: { in: models.map(m => m.providerId) }, enabled: true }, select: { id: true },
    }),
    scope === "platform" ? null : prisma.aITenantModel.findFirst({
      where: { tenantId: scope, modelId: { in: ids }, enabled: false }, select: { id: true },
    }),
  ]);
  if (disabled || models.length !== ids.length || models.some(m => !providers.some(p => p.id === m.providerId))) {
    throw new InvalidAssignment("A selected model or provider is missing or disabled for this scope.");
  }

  // Capability rules: Embeddings accepts only embedding models and has no
  // fallback (mixing models/dimensions in one vector index is forbidden);
  // chat modules never accept an embedding-only model.
  for (const row of assignments) {
    const model = models.find(m => m.id === row.modelId);
    if (!model) continue;
    if (row.moduleKey === "embeddings") {
      if (!isEmbeddingCapable(model)) {
        throw new InvalidAssignment(
          "The Embeddings module only accepts embedding-capable models (e.g. nomic-embed-text)."
        );
      }
      if (row.fallbackModelId) {
        throw new InvalidAssignment("The Embeddings module does not support a fallback model.");
      }
    } else if (!isChatCapable(model)) {
      throw new InvalidAssignment(
        "An embedding-only model cannot be assigned to a chat module."
      );
    }
    if (row.fallbackModelId) {
      const fallback = models.find(m => m.id === row.fallbackModelId);
      if (fallback && !isChatCapable(fallback)) {
        throw new InvalidAssignment("The fallback model must be chat-capable.");
      }
    }
  }

  return prisma.$transaction(assignments.map(({ moduleKey, modelId, fallbackModelId }) => {
    const key = { tenantId: scope, moduleKey };
    const values = { modelId, fallbackModelId: fallbackModelId ?? null };
    return prisma.aIModuleAssignment.upsert({
      where: { tenantId_moduleKey: key }, update: values, create: { ...key, ...values },
    });
  }));
}
