import { describe, expect, it } from "vitest";
import { findTenderNoticesToEntries, findTenderOpportunities } from "./find-tender";

const release = (overrides: Record<string, unknown>) => ({
  ocid: "ocds-h6vhtk-07d2f6",
  id: "118693-2026",
  date: "2026-12-15T14:27:18Z",
  tag: ["tender"],
  buyer: { id: "GB-FTS-1", name: "Example NHS Trust" },
  tender: {
    title: "Digital weight management platform",
    description: "Supply of a digital health platform and software services.",
    status: "active",
    value: { amount: 600000, currency: "GBP" },
    tenderPeriod: { endDate: "2027-01-26T12:00:00Z" },
    classification: { id: "85100000", description: "Health services" },
    documents: [{ url: null }],
  },
  ...overrides,
});

describe("find tender opportunities", () => {
  const today = "2026-12-15";

  it("keeps keyword-matched active tenders with canonical notice URL", () => {
    const out = findTenderOpportunities([release({})], ["digital"], today);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      buyer: "Example NHS Trust",
      deadline: "2027-01-26",
      value: 600000,
      category: "active_notice",
      url: "https://www.find-tender.service.gov.uk/Notice/118693-2026",
    });
  });

  it("excludes awards and expired actives, labels planning notices", () => {
    const award = release({ tag: ["award"], tender: { ...(release({}).tender as object), status: "complete" } });
    const expired = release({
      id: "111111-2026",
      tender: { ...(release({}).tender as object), tenderPeriod: { endDate: "2026-01-01T00:00:00Z" } },
    });
    const planned = release({
      id: "222222-2026",
      tag: ["planning"],
      tender: { ...(release({}).tender as object), status: "planned" },
    });
    const out = findTenderOpportunities([award, expired, planned], ["digital"], today);
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe("planned_notice");
    const entries = findTenderNoticesToEntries(out);
    expect(entries[0].summary).toMatch(/Planned procurement notice/);
    expect(entries[0].organization).toBe("Example NHS Trust");
  });
});
