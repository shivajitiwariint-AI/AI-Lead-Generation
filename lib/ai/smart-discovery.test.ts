import { describe, expect, it } from "vitest";
import {
  industryDefaults,
  profileInput,
  type Strategy,
} from "@/lib/ai/discovery-strategy";
import {
  assembleSmartResults,
  buildSmartSearch,
  draftFromFeedEntry,
  draftRow,
  icpLocationLabel,
  type SmartFeedEntry,
  type SmartRecord,
} from "@/lib/ai/smart-discovery";

const TODAY = "2026-12-15";
const FEED = "https://feeds.example.test/requirements.xml";

function strategy(params: {
  industry?: string;
  products: string[];
  buyers: string[];
  locations?: string[];
  keywords?: string[];
}): Strategy {
  const industry = params.industry ?? "softwareit";
  const template = industryDefaults().find((t) => t.industry === industry)!;
  const base = profileInput.parse({
    industry,
    products: params.products,
    buyers: params.buyers,
    locations: params.locations ?? ["Noida"],
    keywords: params.keywords ?? ["ERP"],
    exclude: [],
    notes: "",
  });
  return {
    ...base,
    template,
    offers: params.products.map((name) => ({
      name,
      offerType: "service",
      keywords: [name.split(" ")[0]],
      features: [],
    })) as unknown as Strategy["offers"],
    version: "version-test",
    approvedBy: "test-user",
  };
}

const softwareProfile = () =>
  strategy({ products: ["ERP Suite"], buyers: ["Manufacturing & B2B"], keywords: ["ERP"] });

const manufacturingIcp = {
  id: "icp-1",
  name: "Manufacturing ERP Buyers",
  version: 1,
  targetIndustries: ["manufacturingb2b"],
  locations: [{ city: "Noida" }],
  positiveKeywords: ["ERP"],
  negativeKeywords: ["job vacancy"],
  products: ["ERP Suite"],
  scoreThreshold: 40,
};

const entry = (overrides: Partial<SmartFeedEntry> & { summary: string }): SmartFeedEntry => ({
  feedUrl: FEED,
  title: "ERP requirement",
  url: "https://buyer.example/rfp/1",
  ...overrides,
});

const record = (draft: ReturnType<typeof draftFromFeedEntry>, id: string): SmartRecord => ({
  id,
  draft,
  row: draftRow(draft),
  feedUrl: FEED,
});

describe("Smart Discovery orchestration", () => {
  it("builds the search from the approved ICP and keeps products in the catalogue", () => {
    const profile = softwareProfile();
    const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    expect(search.products).toEqual(["ERP Suite"]);
    expect(search.location).toBe("Noida");
    expect(search.keywords).toContain("ERP");
    expect(search.exclude).toContain("job vacancy");
    expect(search.minimum).toBe(40);
    expect(search.mode).toBe("hybrid");
    expect(search.icpIds).toEqual(["icp-1"]);
    expect(icpLocationLabel(manufacturingIcp)).toBe("Noida");
  });

  it("extracts only source-backed facts and never copies ICP values into the draft", () => {
    const draft = draftFromFeedEntry(
      entry({
        summary: [
          "Organization: Northstar Precision Works Pvt Ltd",
          "Location: Noida, Uttar Pradesh",
          "Industry: Manufacturing & B2B",
          "Closing date: 2026-12-31",
          "Northstar invites proposals for ERP implementation.",
        ].join("\n"),
      })
    );
    expect(draft.company).toBe("Northstar Precision Works Pvt Ltd");
    expect(draft.location).toBe("Noida, Uttar Pradesh");
    expect(draft.industry).toBe("Manufacturing & B2B");
    expect(draft.deadline).toBe("2026-12-31");
    expect(draft.explicit).toBe(true);

    const bare = draftFromFeedEntry(entry({ summary: "ERP requirement with no labelled facts." }));
    expect(bare.company).toBeNull();
    expect(bare.location).toBeNull();
    expect(bare.industry).toBeNull();
    expect(bare.missingFields).toEqual(
      expect.arrayContaining(["organization", "location", "buyer industry"])
    );
  });

  it("filters irrelevant entries with the existing engine and keeps rejection reasons", () => {
    const profile = softwareProfile();
    const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    const records = [
      record(
        draftFromFeedEntry(
          entry({
            title: "ERP implementation RFP",
            summary:
              "Organization: Northstar Precision Works Pvt Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nNorthstar invites proposals for ERP implementation.\nClosing date: 2026-12-31",
          })
        ),
        "relevant"
      ),
      record(
        draftFromFeedEntry(
          entry({
            title: "Office furniture supply",
            url: "https://buyer.example/rfp/2",
            summary:
              "Organization: Acme Hardware Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nAcme invites proposals for office furniture supply. Closing date: 2026-12-31",
          })
        ),
        "hardware"
      ),
      record(
        draftFromFeedEntry(
          entry({
            title: "ERP role",
            url: "https://buyer.example/rfp/3",
            summary:
              "Organization: Noida Traders\nLocation: Noida\nIndustry: Manufacturing & B2B\nERP requirement. Closing date: 2026-12-31. This is a job vacancy.",
          })
        ),
        "negative"
      ),
      record(
        draftFromFeedEntry(
          entry({
            title: "Old ERP tender",
            url: "https://buyer.example/rfp/4",
            summary:
              "Organization: Legacy Buyer Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nLegacy Buyer invites proposals for ERP.\nClosing date: 2020-01-01",
          })
        ),
        "expired"
      ),
      record(
        draftFromFeedEntry(
          entry({
            title: "Cancelled ERP RFP",
            url: "https://buyer.example/rfp/5",
            summary:
              "Organization: Cancel Buyer Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nCancel Buyer invites proposals for ERP. Closing date: 2026-12-31. This RFP is cancelled.",
          })
        ),
        "withdrawn"
      ),
    ];
    const result = assembleSmartResults({ records, profile, search, leads: [], today: TODAY });
    expect(result.candidates.map((item) => item.id)).toEqual(["relevant"]);
    expect(result.candidates[0].classification).toBe("explicit_active");
    expect(result.stats).toMatchObject({ scanned: 5, relevant: 1, rejected: 4 });
    const reasons = Object.fromEntries(result.rejected.map((item) => [item.company, item.reject]));
    // No ICP positive keyword or product signal in the hardware notice.
    expect(reasons["Acme Hardware Ltd"]).toBe("keyword");
    expect(reasons["Noida Traders"]).toBe("excluded keyword");
    expect(reasons["Legacy Buyer Ltd"]).toBe("expired");
    expect(reasons["Cancel Buyer Ltd"]).toBe("withdrawn");
    expect(result.rejected.find((item) => item.company === "Legacy Buyer Ltd")?.reasons.join(" ")).toMatch(
      /expired/i
    );
  });

  it("separates inferred potential customers from verified requirements", () => {
    const profile = softwareProfile();
    const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    const listing = draftFromFeedEntry(
      entry({
        title: "ERP Suite available",
        summary:
          "Organization: Noida Trading Co\nLocation: Noida\nIndustry: Manufacturing & B2B\nERP Suite for sale. Contact: sales@example.com. Published: 2026-12-01",
      })
    );
    const result = assembleSmartResults({
      records: [record(listing, "listing")],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].classification).toBe("inferred");
    expect(result.stats.verified).toBe(0);
    expect(result.stats.inferred).toBe(1);
  });

  it("detects duplicates against this search and the CRM", () => {
    const profile = softwareProfile();
    const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    const make = (url: string) =>
      record(
        draftFromFeedEntry(
          entry({
            url,
            summary:
              "Organization: Northstar Precision Works Pvt Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nNorthstar invites proposals for ERP implementation. Closing date: 2026-12-31",
          })
        ),
        url
      );
    const withinBatch = assembleSmartResults({
      records: [make("https://buyer.example/rfp/1"), make("https://buyer.example/rfp/1b")],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    expect(withinBatch.candidates).toHaveLength(1);
    expect(withinBatch.stats.duplicates).toBe(1);
    expect(withinBatch.duplicates[0].reason).toBe("Duplicate organization in this search");

    const againstCrm = assembleSmartResults({
      records: [make("https://buyer.example/rfp/1")],
      profile,
      search,
      leads: [{ company: "Northstar Precision Works", sourceUrl: null }],
      today: TODAY,
    });
    expect(againstCrm.candidates).toHaveLength(0);
    expect(againstCrm.stats.duplicates).toBe(1);
  });

  it("rejects location mismatches and missing organizations instead of guessing", () => {
    const profile = softwareProfile();
    const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    const pune = draftFromFeedEntry(
      entry({
        title: "Pune ERP RFP",
        summary:
          "Organization: Pune Manufacturer Ltd\nLocation: Pune\nIndustry: Manufacturing & B2B\nPune Manufacturer invites proposals for ERP. Closing date: 2026-12-31",
      })
    );
    const anonymous = draftFromFeedEntry(
      entry({
        title: "Anonymous ERP requirement",
        summary: "An ERP requirement in Noida. Invites proposals. Closing date: 2026-12-31",
      })
    );
    const result = assembleSmartResults({
      records: [record(pune, "pune"), record(anonymous, "anonymous")],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    expect(result.candidates).toHaveLength(0);
    expect(result.rejected.find((item) => item.company === "Pune Manufacturer Ltd")?.reject).toBe("location");
    expect(result.rejected.find((item) => item.company === null)?.reject).toBe("missing organization");
  });

  it("filters dynamically for a non-software industry", () => {
    const profile = strategy({
      industry: "realestate",
      products: ["Commercial Space"],
      buyers: ["Finance & Insurance"],
      locations: ["Mumbai"],
      keywords: ["commercial space"],
    });
    const icp = {
      id: "icp-re",
      name: "Bank Branches",
      version: 2,
      targetIndustries: ["financeinsurance"],
      locations: [{ city: "Mumbai" }],
      positiveKeywords: ["branch"],
      negativeKeywords: ["residential"],
      products: ["Commercial Space"],
      scoreThreshold: 40,
    };
    const search = buildSmartSearch(profile, [icp], { icpIds: ["icp-re"], limit: 5 });
    const bank = draftFromFeedEntry(
      entry({
        title: "Branch office requirement",
        summary:
          "Organization: HDFC Bank Ltd\nLocation: Mumbai\nIndustry: Finance & Insurance\nHDFC Bank requires commercial space for a new branch. Closing date: 2026-12-31",
      })
    );
    const machinery = draftFromFeedEntry(
      entry({
        title: "Machinery supply",
        url: "https://buyer.example/rfp/9",
        summary:
          "Organization: Steel Works Pvt Ltd\nLocation: Mumbai\nIndustry: Manufacturing & B2B\nSteel Works invites proposals for machinery supply. Closing date: 2026-12-31",
      })
    );
    const result = assembleSmartResults({
      records: [record(bank, "bank"), record(machinery, "machinery")],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    expect(result.candidates.map((item) => item.company)).toEqual(["HDFC Bank Ltd"]);
    expect(result.candidates[0].rankings[0].product).toBe("Commercial Space");
    // The machinery seller fails the ICP's target industry before product matching.
    expect(result.rejected.map((item) => item.reject)).toContain("buyer");
  });
});
