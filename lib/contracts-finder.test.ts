import { describe, expect, it } from "vitest";
import { contractsFinderNoticesToEntries, contractsFinderOpportunities } from "./contracts-finder";

const release = (overrides: Record<string, unknown>) => ({
  id: "1aa7541c-2afa-4025-b06b-ed488d1d8d24-924653",
  date: "2026-12-15T14:01:18Z",
  tag: ["tender"],
  tender: {
    title: "Website development services for council portals",
    description: "Design and build of accessible council websites and digital services.",
    status: "active",
    value: { amount: 450000, currency: "GBP" },
    tenderPeriod: { endDate: "2027-01-15T12:00:00Z" },
    classification: { id: "72212000", description: "Programming services of applications software" },
    documents: [{ url: "https://www.contractsfinder.service.gov.uk/Notice/1aa7541c-2afa-4025-b06b-ed488d1d8d24" }],
  },
  parties: [{ name: "Example Council", roles: ["buyer"] }],
  ...overrides,
});

describe("contracts finder opportunities", () => {
  const today = "2026-12-15";

  it("keeps keyword-matched active tenders with buyer, value and deadline", () => {
    const out = contractsFinderOpportunities([release({})], ["website"], today);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      buyer: "Example Council",
      buyerCountry: "GB",
      value: 450000,
      currency: "GBP",
      deadline: "2027-01-15",
      category: "active_notice",
    });
    expect(out[0].url).toContain("contractsfinder.service.gov.uk/Notice/");
  });

  it("excludes awards, expired tenders and keyword misses", () => {
    const award = release({ tag: ["award"] });
    const expired = release({
      id: "expired-lot",
      tender: {
        ...(release({}).tender as object),
        tenderPeriod: { endDate: "2026-01-01T00:00:00Z" },
      },
    });
    const miss = release({ id: "miss-lot", tender: { ...(release({}).tender as object), title: "Office cleaning services", description: "Daily cleaning." } });
    const out = contractsFinderOpportunities([award, expired, miss], ["website"], today);
    expect(out).toEqual([]);
  });

  it("includes amendments but labels them as amendments in entries", () => {
    const amendment = release({ tag: ["tenderAmendment"] });
    const out = contractsFinderOpportunities([amendment], ["website"], today);
    expect(out[0].category).toBe("amendment");
    const entries = contractsFinderNoticesToEntries(out);
    expect(entries[0].summary).toMatch(/Amendment to an active tender/);
    expect(entries[0].summary).toMatch(/Buyer: Example Council/);
    expect(entries[0].summary).toMatch(/Estimated value: GBP 450,000/);
    expect(entries[0].organization).toBe("Example Council");
  });

  it("matches multi-token keywords across title and description", () => {
    const out = contractsFinderOpportunities([release({})], ["website development"], today);
    expect(out).toHaveLength(1);
  });
});
