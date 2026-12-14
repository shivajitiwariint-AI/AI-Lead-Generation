import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  idealCustomerProfile: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  },
  iCPProduct: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  companyProfile: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { archiveIcp, getIcp, updateIcp } from "@/lib/icp-store";

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((arg: any) =>
    typeof arg === "function" ? arg(db) : Promise.all(arg)
  );
});

describe("ICP tenant isolation", () => {
  it("never reads or writes another tenant's profile", async () => {
    db.idealCustomerProfile.findFirst.mockResolvedValue(null);

    expect(await getIcp("tenant-a", "icp-of-b")).toBeNull();
    expect(await archiveIcp("tenant-a", "icp-of-b")).toBe(false);
    expect(
      await updateIcp({
        tenantId: "tenant-a",
        actorId: "user-a",
        id: "icp-of-b",
        sellerIndustry: null,
        input: { name: "x", targetIndustries: ["education"] },
        canApprove: true,
      })
    ).toBeNull();

    expect(db.idealCustomerProfile.update).not.toHaveBeenCalled();
    expect(db.idealCustomerProfile.findFirst).toHaveBeenCalledWith({
      where: { id: "icp-of-b", tenantId: "tenant-a" },
    });
  });

  it("does not list products of another tenant", async () => {
    db.idealCustomerProfile.findFirst.mockResolvedValue(null);
    await getIcp("tenant-a", "icp-of-b");
    expect(db.iCPProduct.findMany).not.toHaveBeenCalled();
  });
});
