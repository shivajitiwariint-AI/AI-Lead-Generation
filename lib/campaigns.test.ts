import { describe, expect, it } from "vitest";
import {
  buildAudienceWhere,
  campaignScheduleDue,
  normalizeCampaignSettings,
} from "@/lib/campaigns";

describe("normalizeCampaignSettings", () => {
  it("defaults limits and forces approvalRequired", () => {
    const s = normalizeCampaignSettings({});
    expect(s.dailyDiscoveryLimit).toBe(20);
    expect(s.dailyCommunicationLimit).toBe(10);
    expect(s.snapshotLimit).toBe(200);
    expect(s.scheduleEveryHours).toBe(24);
    expect(s.approvalRequired).toBe(true);
  });

  it("cannot disable approval", () => {
    expect(normalizeCampaignSettings({ approvalRequired: false }).approvalRequired).toBe(true);
  });

  it("cleans lists and clamps limits", () => {
    const s = normalizeCampaignSettings({
      productName: " Real Estate CRM ",
      industries: ["realestate", "RealEstate", ""],
      keywords: ["erp"],
      countries: ["India"],
      dailyDiscoveryLimit: 5000,
      dailyCommunicationLimit: 0,
      snapshotLimit: "x",
    });
    expect(s.productName).toBe("Real Estate CRM");
    expect(s.industries).toEqual(["realestate"]);
    expect(s.dailyDiscoveryLimit).toBe(100);
    expect(s.dailyCommunicationLimit).toBe(1);
    expect(s.snapshotLimit).toBe(200);
  });
});

describe("buildAudienceWhere", () => {
  it("targets eligible emailable leads matching settings", () => {
    const settings = normalizeCampaignSettings({
      productName: "Real Estate CRM",
      industries: ["realestate"],
      keywords: ["site visit"],
      countries: ["India"],
    });
    const where = buildAudienceWhere("tenant-1", settings) as any;
    expect(where.tenantId).toBe("tenant-1");
    expect(where.email).toEqual({ not: null });
    expect(where.dataOrigin).toEqual({ notIn: ["mock_demo", "unknown"] });
    expect(where.verificationStatus).toEqual({ notIn: ["unverified", "invalid", "needs_review"] });
    expect(where.OR).toBeDefined();
    expect(where.AND[0].OR).toEqual([{ location: { contains: "India" } }]);
  });

  it("omits OR when no targeting is set", () => {
    const where = buildAudienceWhere("tenant-1", normalizeCampaignSettings({})) as any;
    expect(where.OR).toBeUndefined();
  });
});

describe("campaignScheduleDue", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  it("runs when never run or interval elapsed", () => {
    expect(campaignScheduleDue(null, 24, now)).toBe(true);
    expect(campaignScheduleDue(new Date("2026-12-12T11:00:00Z"), 24, now)).toBe(true);
    expect(campaignScheduleDue(new Date("2026-12-13T00:00:00Z"), 24, now)).toBe(false);
  });
});
