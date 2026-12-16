import { describe, expect, it } from "vitest";
import {
  DISCOVERY_SOURCES,
  runtimeSourceStates,
  selectDiscoverySources,
  summarizeRegistry,
} from "@/lib/discovery-source-registry";

describe("runtime source registry", () => {
  it("filters by opportunity type, country and status without duplicates", () => {
    const tenders = selectDiscoverySources({
      opportunityTypes: ["government_tender"],
      country: "GB",
    });
    expect(tenders.map((source) => source.id)).toEqual(
      expect.arrayContaining(["contracts_finder", "find_a_tender"])
    );
    expect(tenders.some((source) => source.id === "upwork")).toBe(false);
    const verified = selectDiscoverySources({ statuses: ["verified"] });
    expect(verified.map((source) => source.id)).toEqual(
      expect.arrayContaining(["ted", "authorized_feed", "inbound_enquiry"])
    );
    const ids = DISCOVERY_SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("never marks a source operational just because it is listed", () => {
    const summary = summarizeRegistry();
    expect(summary.verified).toBeGreaterThan(0);
    expect(summary.authorization_required).toBeGreaterThan(0);
    expect(summary.manual_only).toBeGreaterThan(0);
    const upwork = DISCOVERY_SOURCES.find((source) => source.id === "upwork");
    expect(upwork?.status).toBe("authorization_required");
    expect(upwork?.limitations).toMatch(/no scraping/i);
  });

  it("layers tenant runtime state over the static registry", () => {
    const url = "https://feeds.acme-requirements.com/requirements.xml";
    const state = runtimeSourceStates({
      sources: [{ sourceType: "discovery_feed", url, approved: true }],
      runs: [
        {
          createdAt: "2026-12-15T10:00:00Z",
          criteria: { smart: { feeds: [{ url }] } },
        },
        {
          createdAt: "2026-12-15T11:00:00Z",
          criteria: { smart: { feeds: [{ url: "https://api.ted.europa.eu/v3/notices/search" }] } },
        },
      ],
    });
    expect(state.authorized_feed.authorized).toBe(true);
    expect(state.authorized_feed.lastRetrieval).toBe("2026-12-15T10:00:00.000Z");
    expect(state.ted.authorized).toBe(true);
    expect(state.ted.lastRetrieval).toBe("2026-12-15T11:00:00.000Z");
    expect(state.upwork.authorized).toBe(false);
    expect(state.upwork.lastRetrieval).toBeNull();
    // M16: connectivity is distinct from registration status.
    expect(state.ted.connectivity).toBe("connected");
    expect(state.upwork.connectivity).toBe("blocked_external");
    expect(state.contracts_finder.connectivity).toBe("connected");
    expect(state.overture_places.workerRequired).toBe(true);
    expect(state.overture_places.execution).toBe("local_worker");
    expect(state.overture_places.dataRetention).toMatch(/attribution/);
    expect(state.authorized_feed.aiProcessing).toMatch(/Not assessed/);
  });

  it("reports no retrieval when nothing ran", () => {
    const state = runtimeSourceStates({ sources: [], runs: [] });
    expect(state.authorized_feed.authorized).toBe(false);
    expect(state.ted.lastRetrieval).toBeNull();
  });
});
