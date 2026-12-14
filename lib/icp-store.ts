import { prisma } from "@/lib/prisma";
import { unknownIcpProducts, type IcpInput, type IcpRecord } from "@/lib/icp";

/**
 * Server-side ICP persistence. Every read/write is tenant-scoped; product
 * associations live in ICPProduct (many-to-many with the catalogue names).
 */

export interface SerializedIcp extends IcpRecord {
  description?: string | null;
  sources?: string[];
  minEvidence?: number;
  qualification?: Record<string, unknown>;
  contactEligibility?: Record<string, unknown>;
  status: string;
  approvedAt: string | null;
  updatedAt: string;
}

function jsonArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

export function serializeIcp(row: any, products: string[]): SerializedIcp {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    description: row.description,
    sellerIndustry: row.sellerIndustry,
    targetIndustries: jsonArray(row.targetIndustries),
    subIndustries: jsonArray(row.subIndustries),
    locations: Array.isArray(row.locations) ? row.locations : [],
    problems: jsonArray(row.problems),
    requirements: jsonArray(row.requirements),
    intentSignals: jsonArray(row.intentSignals),
    positiveKeywords: jsonArray(row.positiveKeywords),
    negativeKeywords: jsonArray(row.negativeKeywords),
    excludedIndustries: jsonArray(row.excludedIndustries),
    sources: jsonArray(row.sources),
    minEvidence: row.minEvidence,
    qualification: row.qualification ?? {},
    scoreThreshold: row.scoreThreshold,
    contactEligibility: row.contactEligibility ?? {},
    products,
    version: row.version,
    status: row.status,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function catalogueProducts(tenantId: string): Promise<string[]> {
  const profile = await prisma.companyProfile.findUnique({
    where: { tenantId },
    select: { products: true, services: true },
  });
  const names = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.map((item: any) => String(item?.name ?? "")).filter(Boolean)
      : [];
  return Array.from(new Set([...names(profile?.products), ...names(profile?.services)])).sort();
}

export async function listIcps(tenantId: string): Promise<SerializedIcp[]> {
  const [rows, links] = await Promise.all([
    prisma.idealCustomerProfile.findMany({
      where: { tenantId },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 200,
    }),
    prisma.iCPProduct.findMany({ where: { tenantId }, select: { icpId: true, productName: true } }),
  ]);
  return rows.map((row) =>
    serializeIcp(
      row,
      links.filter((link) => link.icpId === row.id).map((link) => link.productName)
    )
  );
}

export async function getIcp(tenantId: string, id: string): Promise<SerializedIcp | null> {
  const row = await prisma.idealCustomerProfile.findFirst({ where: { id, tenantId } });
  if (!row) return null;
  const links = await prisma.iCPProduct.findMany({
    where: { tenantId, icpId: row.id },
    select: { productName: true },
  });
  return serializeIcp(row, links.map((link) => link.productName));
}

function scalarData(input: IcpInput, sellerIndustry: string | null) {
  return {
    name: input.name,
    description: input.description ?? null,
    sellerIndustry,
    targetIndustries: input.targetIndustries as any,
    subIndustries: (input.subIndustries ?? []) as any,
    businessModel: input.businessModel ?? null,
    companySize: input.companySize ?? null,
    locations: (input.locations ?? []) as any,
    problems: (input.problems ?? []) as any,
    requirements: (input.requirements ?? []) as any,
    intentSignals: (input.intentSignals ?? []) as any,
    positiveKeywords: (input.positiveKeywords ?? []) as any,
    negativeKeywords: (input.negativeKeywords ?? []) as any,
    excludedIndustries: (input.excludedIndustries ?? []) as any,
    sources: (input.sources ?? []) as any,
    minEvidence: input.minEvidence ?? 0,
    qualification: (input.qualification ?? {}) as any,
    scoreThreshold: input.scoreThreshold ?? 40,
    contactEligibility: (input.contactEligibility ?? {}) as any,
  };
}

async function assertProducts(tenantId: string, products: string[]) {
  const catalogue = await catalogueProducts(tenantId);
  const unknown = unknownIcpProducts(products, catalogue);
  if (unknown.length) {
    throw new Error(`Unknown catalogue product(s): ${unknown.join(", ")}`);
  }
}

export async function createIcp(params: {
  tenantId: string;
  actorId: string;
  sellerIndustry: string | null;
  input: IcpInput;
}): Promise<SerializedIcp> {
  const products = Array.from(new Set(params.input.products ?? []));
  await assertProducts(params.tenantId, products);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.idealCustomerProfile.create({
      data: {
        tenantId: params.tenantId,
        createdBy: params.actorId,
        status: "draft",
        version: 1,
        ...scalarData(params.input, params.sellerIndustry),
      },
    });
    if (products.length) {
      await tx.iCPProduct.createMany({
        data: products.map((productName) => ({
          tenantId: params.tenantId,
          icpId: created.id,
          productName,
        })),
      });
    }
    return created;
  });
  return serializeIcp(row, products);
}

export async function updateIcp(params: {
  tenantId: string;
  actorId: string;
  id: string;
  sellerIndustry: string | null;
  input: IcpInput;
  canApprove: boolean;
}): Promise<SerializedIcp | null> {
  const existing = prisma.idealCustomerProfile.findFirst({
    where: { id: params.id, tenantId: params.tenantId },
  });
  const rowExisting = await existing;
  if (!rowExisting) return null;

  const existingProducts = (
    await prisma.iCPProduct.findMany({
      where: { tenantId: params.tenantId, icpId: rowExisting.id },
      select: { productName: true },
    })
  )
    .map((link) => link.productName)
    .sort();

  const products = Array.from(new Set(params.input.products ?? [])).sort();
  await assertProducts(params.tenantId, products);

  const requestedStatus = params.input.status;
  if (requestedStatus === "approved" && !params.canApprove) {
    throw new Error("Only a Company Owner can approve an ICP profile.");
  }

  const existingAsInput = {
    name: rowExisting.name,
    description: rowExisting.description,
    targetIndustries: jsonArray(rowExisting.targetIndustries),
    subIndustries: jsonArray(rowExisting.subIndustries),
    businessModel: rowExisting.businessModel as IcpInput["businessModel"],
    companySize: rowExisting.companySize,
    locations: Array.isArray(rowExisting.locations) ? (rowExisting.locations as any) : [],
    problems: jsonArray(rowExisting.problems),
    requirements: jsonArray(rowExisting.requirements),
    intentSignals: jsonArray(rowExisting.intentSignals),
    positiveKeywords: jsonArray(rowExisting.positiveKeywords),
    negativeKeywords: jsonArray(rowExisting.negativeKeywords),
    excludedIndustries: jsonArray(rowExisting.excludedIndustries),
    sources: jsonArray(rowExisting.sources),
    minEvidence: rowExisting.minEvidence,
    qualification: (rowExisting.qualification ?? {}) as Record<string, unknown>,
    scoreThreshold: rowExisting.scoreThreshold,
    contactEligibility: (rowExisting.contactEligibility ?? {}) as Record<string, unknown>,
  } as IcpInput;

  const changingDefinition =
    JSON.stringify(products) !== JSON.stringify(existingProducts) ||
    JSON.stringify(scalarData(params.input, params.sellerIndustry)) !==
      JSON.stringify(scalarData(existingAsInput, rowExisting.sellerIndustry));
  const nextStatus =
    requestedStatus === "approved"
      ? "approved"
      : requestedStatus === "archived"
        ? "archived"
        : changingDefinition
          ? "draft" // any edit re-enters review
          : rowExisting.status;
  const nextVersion = changingDefinition ? rowExisting.version + 1 : rowExisting.version;

  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.idealCustomerProfile.update({
      where: { id: rowExisting.id },
      data: {
        ...scalarData(params.input, params.sellerIndustry),
        status: nextStatus,
        version: nextVersion,
        ...(nextStatus === "approved"
          ? { approvedBy: params.actorId, approvedAt: new Date() }
          : { approvedBy: null, approvedAt: null }),
      },
    });
    await tx.iCPProduct.deleteMany({ where: { tenantId: params.tenantId, icpId: rowExisting.id } });
    if (products.length) {
      await tx.iCPProduct.createMany({
        data: products.map((productName) => ({
          tenantId: params.tenantId,
          icpId: rowExisting.id,
          productName,
        })),
      });
    }
    return updated;
  });
  return serializeIcp(row, products);
}

export async function cloneIcp(params: {
  tenantId: string;
  actorId: string;
  id: string;
}): Promise<SerializedIcp | null> {
  const source = await getIcp(params.tenantId, params.id);
  if (!source) return null;
  const catalogue = await catalogueProducts(params.tenantId);
  const name = `${source.name} (copy)`.slice(0, 150);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.idealCustomerProfile.create({
      data: {
        tenantId: params.tenantId,
        createdBy: params.actorId,
        name,
        description: source.description ?? null,
        sellerIndustry: source.sellerIndustry ?? null,
        targetIndustries: source.targetIndustries as any,
        subIndustries: (source.subIndustries ?? []) as any,
        locations: (source.locations ?? []) as any,
        problems: (source.problems ?? []) as any,
        requirements: (source.requirements ?? []) as any,
        intentSignals: (source.intentSignals ?? []) as any,
        positiveKeywords: (source.positiveKeywords ?? []) as any,
        negativeKeywords: (source.negativeKeywords ?? []) as any,
        excludedIndustries: (source.excludedIndustries ?? []) as any,
        sources: (source.sources ?? []) as any,
        minEvidence: source.minEvidence ?? 0,
        qualification: (source.qualification ?? {}) as any,
        scoreThreshold: source.scoreThreshold ?? 40,
        contactEligibility: (source.contactEligibility ?? {}) as any,
        status: "draft",
        version: 1,
      },
    });
    const products = (source.products ?? []).filter((product) => catalogue.includes(product));
    if (products.length) {
      await tx.iCPProduct.createMany({
        data: products.map((productName) => ({
          tenantId: params.tenantId,
          icpId: created.id,
          productName,
        })),
      });
    }
    return created;
  });
  return serializeIcp(row, source.products ?? []);
}

export async function archiveIcp(tenantId: string, id: string): Promise<boolean> {
  const existing = await prisma.idealCustomerProfile.findFirst({ where: { id, tenantId } });
  if (!existing) return false;
  await prisma.idealCustomerProfile.update({
    where: { id: existing.id },
    data: { status: "archived" },
  });
  return true;
}
