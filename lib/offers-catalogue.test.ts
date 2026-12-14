import { describe, expect, it } from "vitest";
import {
  MEDHAVYA_CATALOGUE_SEED,
  activeOffers,
  mergeCatalogue,
  normalizeCatalogue,
  normalizeOffer,
} from "@/lib/offers-catalogue";
import { loadOffers, matchOffers } from "@/lib/ai/matching";

describe("normalizeOffer", () => {
  it("trims strings, validates URLs, and keeps numbers sane", () => {
    const offer = normalizeOffer({
      name: "  Real Estate CRM  ",
      description: "  CRM for builders ",
      demoUrl: "https://example.com/demo",
      videoDemoUrl: "notaurl",
      startingPrice: "4999.5",
      currency: "inr",
      features: [" Enquiries ", "", "enquiries", "Follow-ups"],
      screenshots: ["https://example.com/a.png", "ftp://bad.example/x.png"],
      active: false,
    });
    expect(offer?.name).toBe("Real Estate CRM");
    expect(offer?.description).toBe("CRM for builders");
    expect(offer?.demoUrl).toBe("https://example.com/demo");
    expect(offer?.videoDemoUrl).toBeUndefined();
    expect(offer?.startingPrice).toBe(4999.5);
    expect(offer?.currency).toBe("INR");
    expect(offer?.features).toEqual(["Enquiries", "Follow-ups"]);
    expect(offer?.screenshots).toEqual(["https://example.com/a.png"]);
    expect(offer?.active).toBe(false);
  });

  it("never invents a price or URL when absent/invalid", () => {
    const offer = normalizeOffer({ name: "Website Audit", startingPrice: -5, demoUrl: "javascript:alert(1)" });
    expect(offer?.startingPrice).toBeNull();
    expect(offer?.demoUrl).toBeUndefined();
  });

  it("rejects entries without a name and defaults active=true", () => {
    expect(normalizeOffer({ description: "no name" })).toBeNull();
    expect(normalizeOffer(null)).toBeNull();
    expect(normalizeOffer({ name: "X" })?.active).toBe(true);
  });

  it("preserves legacy priceHint", () => {
    expect(normalizeOffer({ name: "X", priceHint: "from ₹9,999" })?.priceHint).toBe("from ₹9,999");
  });
});

describe("catalogue merge (Medhavya seed)", () => {
  it("seed has all 15 offerings with no invented prices or URLs", () => {
    expect(MEDHAVYA_CATALOGUE_SEED).toHaveLength(15);
    for (const offer of MEDHAVYA_CATALOGUE_SEED) {
      expect(offer.startingPrice).toBeNull();
      expect(offer.demoUrl).toBeUndefined();
      expect(offer.videoDemoUrl).toBeUndefined();
      expect(offer.screenshots).toEqual([]);
      expect(offer.name).toBeTruthy();
    }
  });

  it("merge is idempotent and owner edits win", () => {
    const existing = normalizeCatalogue([
      { name: "AI Lead Generation", description: "Owner-customized description" },
    ]);
    const merged = mergeCatalogue(existing, MEDHAVYA_CATALOGUE_SEED);
    expect(merged).toHaveLength(15);
    expect(merged.find((o) => o.name === "AI Lead Generation")?.description).toBe(
      "Owner-customized description"
    );
    const remerged = mergeCatalogue(merged, MEDHAVYA_CATALOGUE_SEED);
    expect(remerged).toHaveLength(15);
  });

  it("activeOffers excludes inactive entries", () => {
    const offers = normalizeCatalogue([
      { name: "Active One" },
      { name: "Inactive One", active: false },
    ]);
    expect(activeOffers(offers).map((o) => o.name)).toEqual(["Active One"]);
  });
});

describe("matching integration", () => {
  it("loadOffers skips inactive offerings and exposes catalogue fields", () => {
    const offers = loadOffers({
      products: [
        { name: "Real Estate CRM", description: "CRM", features: ["site visit scheduling"], active: true },
        { name: "Hidden Offer", active: false },
      ],
      services: [{ name: "Website Audit", problemSolved: "visitors leave without enquiring" }],
    });
    expect(offers.map((o) => o.name)).toEqual(["Real Estate CRM", "Website Audit"]);
    expect(offers[0].features).toContain("site visit scheduling");
    expect(offers[1].problemSolved).toContain("enquiring");
  });

  it("feature/problem keywords contribute to match scoring", () => {
    const offers = loadOffers({
      products: [{ name: "Real Estate CRM", features: ["site visit scheduling", "follow-up reminders"] }],
    });
    const { matches } = matchOffers(
      { requirement: "We need site visit scheduling and follow-up reminders for property enquiries" },
      offers
    );
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].offer).toBe("Real Estate CRM");
    expect(matches[0].score).toBeGreaterThan(0);
  });
});
