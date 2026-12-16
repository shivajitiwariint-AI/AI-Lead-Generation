import { describe, expect, it } from "vitest";
import {
  evaluateEvidence,
  industryDefaults,
  profileInput,
  websiteEvidencePoints,
  type Strategy,
} from "@/lib/ai/discovery-strategy";
import { extractEvidence } from "@/lib/ai/evidence-extract";
import { parseRequirementFeed } from "@/lib/ai/requirement-feed";
import { formatIndustry } from "@/lib/industry";
import {
  applyExtractedFacts,
  assembleSmartResults,
  buildSmartSearch,
  draftFromFeedEntry,
  draftFromOvertureRecord,
  draftRow,
  excludesGovernmentSources,
  icpLocationLabel,
  needsGroundedExtraction,
  organizationFromText,
  opportunitySources,
  applyWebsiteObservation,
  preliminaryEligibleForWebsite,
  tenderFeedKind,
  websiteObservationSummary,
  websiteProblemSignals,
  savedResultReusable,
  type SmartDraft,
  type SmartFeedEntry,
  type SmartRecord,
} from "@/lib/ai/smart-discovery";
import { TED_SEARCH_URL } from "@/lib/ted";
import { CF_SEARCH_URL } from "@/lib/contracts-finder";
import { FT_SEARCH_URL } from "@/lib/find-tender";
import { CA_OPEN_TENDERS_URL } from "@/lib/canadabuys";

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
        summary: "An ERP requirement in Noida. Invites proposals.\nLocation: Noida\nIndustry: Manufacturing & B2B\nClosing date: 2026-12-31",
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

const FEED_URL_LIVE = "https://feeds.acme-requirements.com/requirements.xml";
// Regression fixture modelled on the observed production feed structure:
// department names embedded in titles/descriptions, buyer metadata, hardware
// notices, expired and duplicate entries.
const PRODUCTION_LIKE_RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Authorized requirement feed</title>
<item>
  <title>Supply of Desktop Computers, Printers and CCTV Cameras - Health and Family Welfare Department Kerala</title>
  <link>https://tenders.acme-requirements.com/1</link>
  <description>Health and Family Welfare Department Kerala invites tenders for supply of desktop computers, printers and CCTV cameras.
Location: Noida
Industry: Manufacturing &amp; B2B</description>
  <pubDate>Mon, 15 Dec 2026 10:00:00 GMT</pubDate>
</item>
<item>
  <title>ERP implementation and inventory management requirement</title>
  <link>https://tenders.acme-requirements.com/2</link>
  <description>Organisation Name: Northstar Precision Works Pvt Ltd
Location: Noida
Industry: Manufacturing &amp; B2B
Closing date: 2026-12-31
Northstar invites proposals for ERP implementation and inventory management.</description>
  <pubDate>Mon, 15 Dec 2026 10:00:00 GMT</pubDate>
</item>
<item>
  <title>Procurement notice for software development</title>
  <link>https://tenders.acme-requirements.com/3</link>
  <buyer>Kerala State Electronics Development Corporation</buyer>
  <description>Industry: Manufacturing &amp; B2B
Location: Noida
Kerala State Electronics Development Corporation requires ERP software development services. Bid submission end date: 2026-12-30</description>
</item>
<item>
  <title>ERP support requirement</title>
  <link>https://tenders.acme-requirements.com/4</link>
  <description>Organisation Name: Northstar Precision Works Pvt Ltd
Location: Noida
Industry: Manufacturing &amp; B2B
Northstar invites proposals for ERP support. Closing date: 2026-12-31</description>
</item>
<item>
  <title>Old ERP tender</title>
  <link>https://tenders.acme-requirements.com/5</link>
  <description>Organisation Name: Legacy Buyer Ltd
Location: Noida
Industry: Manufacturing &amp; B2B
Legacy Buyer invites proposals for ERP. Closing date: 2020-01-01</description>
</item>
<item>
  <title>General announcement</title>
  <link>https://tenders.acme-requirements.com/6</link>
  <description>General announcement from an unnamed buyer.
Location: Noida
Industry: Manufacturing &amp; B2B
ERP requirement.</description>
</item>
</channel></rss>`;

describe("Smart Discovery feed extraction fix", () => {
  const profile = softwareProfile();
  const search = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 10 });

  const parseFeed = () => parseRequirementFeed(PRODUCTION_LIKE_RSS, "application/rss+xml", FEED_URL_LIVE);

  it("keeps buyer names embedded in feed text and structured metadata", () => {
    const entries = parseFeed().entries;
    const drafts = entries.map((item) => ({ item, draft: draftFromFeedEntry(item) }));
    const hardware = drafts.find(({ item }) => item.url.endsWith("/1"))!;
    expect(hardware.draft.company).toBe("Health and Family Welfare Department");
    const labelled = drafts.find(({ item }) => item.url.endsWith("/2"))!;
    expect(labelled.draft.company).toBe("Northstar Precision Works Pvt Ltd");
    expect(labelled.draft.location).toBe("Noida");
    expect(labelled.draft.industry).toBe("Manufacturing & B2B");
    expect(labelled.draft.deadline).toBe("2026-12-31");
    const structured = drafts.find(({ item }) => item.url.endsWith("/3"))!;
    expect(structured.item.organization).toBe("Kerala State Electronics Development Corporation");
    expect(structured.draft.company).toBe("Kerala State Electronics Development Corporation");
    expect(structured.draft.deadline).toBe("2026-12-30");
  });

  it("never invents an organization and refuses an unbounded run", () => {
    expect(organizationFromText("General announcement with no buyer details.")).toBeNull();
    expect(
      organizationFromText("Supply of Desktop Computers Health and Family Welfare Department")
    ).not.toBe("Supply of Desktop Computers Health and Family Welfare Department");
  });

  it("reports distinct rejection reasons instead of a generic missing organization", () => {
    const records: SmartRecord[] = parseFeed().entries.map((item) => ({
      id: item.url,
      draft: draftFromFeedEntry(item),
      row: draftRow(draftFromFeedEntry(item)),
      feedUrl: item.feedUrl,
    }));
    const result = assembleSmartResults({ records, profile, search, leads: [], today: TODAY });
    const byUrl = Object.fromEntries(result.rejected.map((item) => [item.url, item]));
    // Hardware is rejected for the product/keyword mismatch, not because the
    // department name failed to parse.
    expect(byUrl["https://tenders.acme-requirements.com/1"].reject).toBe("keyword");
    expect(byUrl["https://tenders.acme-requirements.com/1"].company).toBe(
      "Health and Family Welfare Department"
    );
    expect(byUrl["https://tenders.acme-requirements.com/5"].reject).toBe("expired");
    expect(byUrl["https://tenders.acme-requirements.com/6"].reject).toBe("missing organization");
    expect(result.rejected.some((item) => item.reject === "missing organization" && item.url?.endsWith("/1"))).toBe(
      false
    );
    expect(result.duplicates[0].company).toBe("Northstar Precision Works Pvt Ltd");
    expect(result.duplicates[0].reason).toBe("Duplicate organization in this search");
    const reasons = new Set(result.rejected.map((item) => item.reject));
    expect(reasons.size).toBeGreaterThan(1);
    const erp = result.candidates.find((item) => item.company === "Northstar Precision Works Pvt Ltd");
    expect(erp?.classification).toBe("explicit_active");
  });

  it("stages grounded extraction only for potentially relevant entries and never overwrites facts", () => {
    const hardware = draftFromFeedEntry(
      entry({
        title: "Printer supply",
        summary: "Organization: Acme Hardware Ltd\nLocation: Noida\nIndustry: Manufacturing & B2B\nAcme invites proposals for printer supply. Closing date: 2026-12-31",
      })
    );
    const hardwareEvaluation = assembleSmartResults({
      records: [record(hardware, "hardware")],
      profile,
      search,
      leads: [],
      today: TODAY,
    }).rejected.length
      ? { reject: "keyword", rankings: [{ points: 0 }] }
      : { reject: null, rankings: [{ points: 0 }] };
    expect(needsGroundedExtraction(hardware, hardwareEvaluation)).toBe(false);

    const promising = draftFromFeedEntry(
      entry({
        title: "ERP requirement from an unnamed buyer",
        summary: "ERP implementation is required in Noida. Closing date: 2026-12-31",
      })
    );
    expect(promising.company).toBeNull();
    expect(needsGroundedExtraction(promising, { reject: null, rankings: [{ points: 25 }] })).toBe(true);

    const extracted = extractEvidence(
      "Organization: Grounded Buyer Ltd\nLocation: Pune\nClosing date: 2026-12-28"
    );
    const applied = applyExtractedFacts({ ...promising, location: "Noida" }, extracted);
    expect(applied.draft.company).toBe("Grounded Buyer Ltd");
    expect(applied.draft.location).toBe("Noida");
    // Existing facts are never overwritten by the enrichment stage.
    expect(applied.draft.deadline).toBe("2026-12-31");
    const emptyDeadline = applyExtractedFacts({ ...promising, deadline: undefined }, extracted);
    expect(emptyDeadline.draft.deadline).toBe("2026-12-28");
    expect(applied.filled).toEqual(expect.arrayContaining(["company"]));
  });

  it("keeps all ten industry configurations working through the same dynamic path", () => {
    for (const template of industryDefaults()) {
      const industryProfile = strategy({
        industry: template.industry,
        products: ["Widget"],
        buyers: [formatIndustry(template.industry)],
        locations: ["Noida"],
        keywords: ["widget"],
      });
      const icp = {
        id: `icp-${template.industry}`,
        version: 1,
        targetIndustries: [template.industry],
        locations: [{ city: "Noida" }],
        positiveKeywords: ["widget"],
        negativeKeywords: [],
        products: ["Widget"],
        scoreThreshold: 0,
      };
      const industrySearch = buildSmartSearch(industryProfile, [icp], {
        icpIds: [icp.id],
        limit: 5,
      });
      const draft = draftFromFeedEntry({
        feedUrl: FEED,
        title: "Widget requirement",
        url: `https://buyer.acme-requirements.com/${template.industry}`,
        summary: `Organization: Buyer ${template.name} Ltd\nLocation: Noida\nIndustry: ${formatIndustry(
          template.industry
        )}\nBuyer invites proposals for widget supply. Closing date: 2026-12-31`,
      });
      const result = assembleSmartResults({
        records: [record(draft, template.industry)],
        profile: industryProfile,
        search: industrySearch,
        leads: [],
        today: TODAY,
      });
      expect(result.candidates, template.industry).toHaveLength(1);
    }
  });
});

describe("structured feed segment metadata", () => {
  it("reads the buyer and closing date from the production description format", () => {
    const entry = {
      feedUrl: FEED,
      title: "Entry and Mid Level Laptop - Notebook",
      url: "https://freetender.example/tender/1",
      summary:
        "Health and Family Welfare Department Kerala · India · IT & Telecom · Closes 24 Dec 2026",
    };
    const draft = draftFromFeedEntry(entry);
    expect(draft.company).toBe("Health and Family Welfare Department Kerala");
    expect(draft.deadline).toBe("2026-12-24");

    const lower = draftFromFeedEntry({
      ...entry,
      summary: "urban affairs department · India · IT & Telecom · Closes 25 Dec 2026",
    });
    expect(lower.company).toBe("urban affairs department");
    expect(lower.deadline).toBe("2026-12-25");

    const noClosing = draftFromFeedEntry({
      ...entry,
      summary: "Some Organization · India · IT & Telecom",
    });
    expect(noClosing.company).toBeNull();
    expect(noClosing.deadline).toBeUndefined();
  });
});

describe("market scope and opportunity types", () => {
  it("marks international searches as remote and keeps only permitted sources", () => {
    const profile = softwareProfile();
    const international = buildSmartSearch(
      profile,
      [manufacturingIcp],
      { icpIds: ["icp-1"], limit: 5 },
      { marketScope: "international", sources: ["tender", "rfp"], planningSignals: ["branch expansion"] }
    );
    expect(international.remote).toBe(true);
    expect(international.sources).toEqual(["tender", "rfp"]);
    expect(international.planningSignals).toEqual(["branch expansion"]);
    const domestic = buildSmartSearch(profile, [manufacturingIcp], { icpIds: ["icp-1"], limit: 5 });
    expect(domestic.remote).toBeUndefined();
  });

  it("maps opportunity types to evidence kinds without hardcoding a tenant", () => {
    expect(opportunitySources(["all"])).toBeUndefined();
    expect(opportunitySources([])).toBeUndefined();
    expect(opportunitySources(["government"])).toEqual(
      expect.arrayContaining(["tender", "procurement", "notice", "rfp"])
    );
    expect(opportunitySources(["website"])).toEqual(expect.arrayContaining(["website", "business"]));
    expect(opportunitySources(["international"])).toBeUndefined();
  });
});

describe("directory prospect qualification (production regression 2026-12-16)", () => {
  const webProfile = () =>
    strategy({
      products: ["Business Website Development"],
      buyers: ["Retail & Wholesale", "Real Estate", "Education"],
      keywords: ["website"],
    });
  const webIcp = {
    id: "icp-web",
    name: "Website Development Prospects",
    version: 2,
    targetIndustries: ["retailwholesale", "realestate", "education"],
    locations: [{ city: "Noida" }],
    positiveKeywords: ["website development"],
    negativeKeywords: [],
    products: ["Business Website Development"],
    scoreThreshold: 0,
  };
  const overtureRecord = (over: Record<string, unknown>) => {
    const normalized = draftFromOvertureRecord(
      {
        sourceRecordId: "rec-1",
        name: "FreshMart Grocery Store",
        category: "grocery_store",
        website: "https://freshmart.example.com",
        country: "IN",
        locality: "Noida",
        region: "Uttar Pradesh",
        confidence: 0.8,
        provenance: { dataset: "meta", provider: "meta", license: "CDLA-Permissive-2.0" },
        datasetRelease: "2026-11-18.0",
        attribution: "Overture Maps Foundation - Places",
        ...over,
      },
      { overtureJobId: "job-1", overtureRunId: "run-1" }
    );
    expect(normalized).not.toBeNull();
    return { id: "cand-1", draft: normalized!.draft, row: draftRow(normalized!.draft) } as SmartRecord;
  };

  it("does not reject grocery/retail directory records for buyer or keyword reasons", () => {
    const profile = webProfile();
    const search = buildSmartSearch(
      profile,
      [webIcp],
      { icpIds: ["icp-web"], location: "Noida", limit: 5 },
      { sources: ["business"] }
    );
    // Grocery has no website-product tokens, so it may still fail on product
    // relevance - but never on buyer industry or the keyword hard filter.
    const assembled = assembleSmartResults({
      records: [overtureRecord({})],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    const rejectReasons = assembled.rejected.map((r) => r.reject);
    expect(rejectReasons).not.toContain("buyer");
    expect(rejectReasons).not.toContain("keyword");
  });

  it("qualifies a matching software directory prospect as inferred (never explicit)", () => {
    const profile = webProfile();
    const search = buildSmartSearch(
      profile,
      [webIcp],
      { icpIds: ["icp-web"], location: "Noida", limit: 5 },
      { sources: ["business"] }
    );
    const assembled = assembleSmartResults({
      records: [
        overtureRecord({
          name: "Acme Business Web Development",
          category: "shopping",
          sourceRecordId: "rec-2",
        }),
      ],
      profile,
      search,
      leads: [],
      today: TODAY,
    });
    expect(assembled.candidates).toHaveLength(1);
    expect(assembled.candidates[0].classification).toBe("inferred");
    expect(assembled.candidates[0].explicit).toBe(false);
  });

  describe("opportunity-type source filtering (Task 1)", () => {
    it("direct + website permits business/request/website and excludes government kinds", () => {
      const permitted = opportunitySources(["direct", "website"])!;
      expect(permitted).toEqual(expect.arrayContaining(["business", "request", "website"]));
      for (const gov of ["tender", "procurement", "notice", "rfp", "supplier"]) {
        expect(permitted).not.toContain(gov);
      }
    });

    it("government searches still permit procurement kinds (functionality preserved)", () => {
      const permitted = opportunitySources(["government"])!;
      expect(permitted).toEqual(expect.arrayContaining(["tender", "procurement", "notice"]));
      const contract = opportunitySources(["contract"])!;
      expect(contract).toEqual(expect.arrayContaining(["procurement", "rfp"]));
    });

    it("unrestricted selection permits every source kind", () => {
      expect(opportunitySources([])).toBeUndefined();
      expect(opportunitySources(["all"])).toBeUndefined();
    });

    it("detects government tender feeds by origin (production freetender defect)", () => {
      // Actual feed from run 1ecca128: 20 tender entries classified as plain
      // "request" by wording and reached location scoring in a Direct search.
      expect(tenderFeedKind("https://freetender.net/feed.xml?country=IN&sector=it-telecom")).toBe("tender");
      expect(tenderFeedKind(TED_SEARCH_URL)).toBe("tender");
      expect(tenderFeedKind(CF_SEARCH_URL)).toBe("tender");
      expect(tenderFeedKind(FT_SEARCH_URL)).toBe("tender");
      expect(tenderFeedKind(CA_OPEN_TENDERS_URL)).toBe("tender");
      expect(tenderFeedKind("https://feeds.example.com/business.xml")).toBeNull();
      expect(tenderFeedKind(null)).toBeNull();
      expect(tenderFeedKind("not a url")).toBeNull();
    });

    it("government exclusion rule matches only searches with no government source", () => {
      expect(excludesGovernmentSources(opportunitySources(["direct", "website"])!)).toBe(true);
      expect(excludesGovernmentSources(opportunitySources(["government"])!)).toBe(false);
      expect(excludesGovernmentSources(opportunitySources(["contract"])!)).toBe(false);
      expect(excludesGovernmentSources(opportunitySources(["freelance"])!)).toBe(false);
      expect(excludesGovernmentSources(undefined)).toBe(false);
    });
  });

  describe("website intelligence eligibility (Task 2)", () => {
    it("only https candidates that passed hard filters reach Lighthouse", () => {
      expect(preliminaryEligibleForWebsite({ reject: null }, "https://example.com")).toBe(true);
      // Minimum-score rejects still get website evidence before final scoring.
      expect(preliminaryEligibleForWebsite({ reject: "minimum score" }, "https://example.com")).toBe(true);
      // Hard-filter failures never reach Lighthouse.
      expect(preliminaryEligibleForWebsite({ reject: "location" }, "https://example.com")).toBe(false);
      expect(preliminaryEligibleForWebsite({ reject: "buyer" }, "https://example.com")).toBe(false);
      expect(preliminaryEligibleForWebsite({ reject: "keyword" }, "https://example.com")).toBe(false);
      // No URL, non-HTTPS or unsafe URLs are excluded.
      expect(preliminaryEligibleForWebsite({ reject: null }, null)).toBe(false);
      expect(preliminaryEligibleForWebsite({ reject: null }, undefined)).toBe(false);
      expect(preliminaryEligibleForWebsite({ reject: null }, "http://example.com")).toBe(false);
      expect(preliminaryEligibleForWebsite({ reject: null }, "javascript:alert(1)")).toBe(false);
    });
  });

  describe("website observation summaries (Task 3/5)", () => {
    it("reports measured scores and observed issues without inventing problems", () => {
      const summary = websiteObservationSummary({
        available: true,
        fetchedAt: "2026-12-16T05:00:00.000Z",
        scores: { performance: 42, accessibility: 88, bestPractices: 71, seo: 64 },
        metrics: { lcpMs: 4200, tbtMs: 310 },
        audits: [
          // Lighthouse probe scales audit scores to 0-100.
          { title: "Largest Contentful Paint", score: 40 },
          { title: "Full accessibility scan passed", score: 100 },
        ],
      });
      expect(summary).toContain("Performance 42");
      expect(summary).toContain("Accessibility 88");
      expect(summary).toContain("LCP 4200ms");
      expect(summary).toContain("Largest Contentful Paint");
      // Passing audits are not reported as issues.
      expect(summary).not.toContain("Full accessibility scan passed");
      // No fabricated conclusions or intent claims.
      expect(summary).not.toMatch(/purchase intent|needs a website|buying/i);
    });

    it("states load failures factually", () => {
      expect(
        websiteObservationSummary({ available: false, fetchedAt: "2026-12-16T05:00:00.000Z", error: "net::ERR" })
      ).toContain("could not be loaded");
      expect(websiteObservationSummary(null)).toBeNull();
      expect(websiteObservationSummary(undefined)).toBeNull();
    });
  });

  describe("website observations never manufacture qualification points (Task 3)", () => {
    const OBSERVATION =
      "Website check 2026-12-16: Performance 42, Accessibility 88, Best practices 71, SEO 64; LCP 4200ms, TBT 310ms. Observed issues: Largest Contentful Paint.";

    const baseDraft = (): SmartDraft => ({
      title: "Grocery store in Noida",
      company: "Grocery 4u Retail",
      industry: "Retail & Wholesale",
      location: "Noida",
      url: "https://grocery4u.example.com/",
      evidence: "Grocery 4u Retail, Noida. General store listing.",
      kind: "business",
      explicit: false,
      withdrawn: false,
      excerpts: {},
      missingFields: [],
    });

    it("attaches the observation for human review without changing evidence or score", () => {
      const profile = strategy({
        products: ["Business Website Development"],
        buyers: ["Retail & Wholesale"],
        locations: ["Noida"],
        keywords: ["website"],
      });
      const search = buildSmartSearch(
        profile,
        [],
        { icpIds: [], location: "Noida", limit: 5 },
        { sources: ["business"] }
      );
      const base = baseDraft();
      const applied = applyWebsiteObservation(base, OBSERVATION, 35);
      // The observation is stored for display only: evidence stays untouched.
      expect(applied.evidence).toBe(base.evidence);
      expect(applied.websiteObservation).toBe(OBSERVATION);
      expect(applied.preliminaryScore).toBe(35);
      const before = evaluateEvidence(draftRow(base), profile, search, TODAY);
      const after = evaluateEvidence(draftRow(applied), profile, search, TODAY);
      expect(after.score).toBe(before.score);
      expect(after.reject).toBe(before.reject);

      // Proof of the defect this guards against: with the bare "website"
      // keyword in the profile, appending the observation boilerplate to the
      // evidence would self-match and inflate the score (audit-completed
      // points), which is exactly what must never happen.
      const oldBehavior = { ...base, evidence: `${base.evidence} ${OBSERVATION}` };
      const oldEval = evaluateEvidence(draftRow(oldBehavior), profile, search, TODAY);
      expect(oldEval.score).toBeGreaterThan(after.score);
    });
  });

  describe("evidence-based website qualification (deterministic, bounded)", () => {
    const lighthouse = (over: Record<string, any> = {}) => ({
      available: true,
      fetchedAt: "2026-12-16T05:00:00.000Z",
      scores: { performance: 80, accessibility: 88, bestPractices: 73, seo: 100 },
      metrics: { lcpMs: 2600, tbtMs: 321, clsMilli: 10, ttfbMs: 100 },
      audits: [
        { id: "server-response-time", title: "Initial server response time", score: 90 },
        { id: "largest-contentful-paint", title: "Largest Contentful Paint", score: 50 },
      ],
      ...over,
    });

    const baseDraft = (): SmartDraft => ({
      title: "Grocery store in Noida",
      company: "Grocery 4u Retail",
      industry: "Retail & Wholesale",
      location: "Noida",
      url: "https://grocery4u.example.com/",
      evidence: "Grocery 4u Retail, Noida. General store listing.",
      kind: "business",
      explicit: false,
      withdrawn: false,
      excerpts: {},
      missingFields: [],
    });

    it("a healthy site produces no signals and no improvement points", () => {
      const healthy = lighthouse({
        scores: { performance: 95, accessibility: 98, bestPractices: 100, seo: 100 },
        metrics: { lcpMs: 1200, tbtMs: 50 },
        audits: [{ id: "document-title", title: "Document has a title", score: 100 }],
      });
      expect(websiteProblemSignals(healthy)).toEqual([]);
      expect(
        websiteEvidencePoints(
          [{ name: "SEO Services", keywords: ["seo"] }, { name: "Business Website Development" }],
          websiteProblemSignals(healthy)
        )
      ).toEqual({ points: 0, reasons: [] });
    });

    it("an unavailable site yields no signals - nothing was measured", () => {
      expect(websiteProblemSignals({ available: false, error: "net::ERR" })).toEqual([]);
      expect(websiteProblemSignals(null)).toEqual([]);
    });

    it("attributes measured problems to at most one signal per domain", () => {
      const signals = websiteProblemSignals(lighthouse());
      const domains = signals.map((s) => s.domain);
      expect(domains).toContain("performance");
      expect(new Set(domains).size).toBe(domains.length);
      const perf = signals.find((s) => s.domain === "performance")!;
      expect(perf.evidence).toContain("LCP 2600ms");
      expect(perf.evidence).toContain("largest-contentful-paint");
    });

    it("scores only offers whose declared capabilities match the measured problem", () => {
      const signals = [{ domain: "seo", evidence: "SEO 75/100" }];
      // Generic web offer: small, bounded relevance.
      expect(websiteEvidencePoints([{ name: "Business Website Development" }], signals).points).toBe(1);
      // No matching capability: nothing.
      expect(websiteEvidencePoints([{ name: "Payroll Software" }], signals).points).toBe(0);
      const specific = websiteEvidencePoints([{ name: "SEO Services", keywords: ["seo"] }], signals);
      expect(specific.points).toBe(3);
      expect(specific.reasons[0]).toContain('"SEO Services"');
      expect(specific.reasons[0]).toContain("SEO 75/100");
      expect(specific.reasons[0]).toContain("no buying intent implied");
    });

    it("never scores the same observation twice and stays under the cap", () => {
      const onePerDomain = [
        { domain: "seo", evidence: "SEO 40/100" },
        { domain: "performance", evidence: "Performance 30/100" },
        { domain: "accessibility", evidence: "Accessibility 50/100" },
        { domain: "best-practices", evidence: "Best practices 60/100" },
      ];
      const duplicated = [...onePerDomain, ...onePerDomain, { domain: "seo", evidence: "SEO 40/100" }];
      const offers = [{ name: "SEO Services", keywords: ["seo"] }, { name: "Business Website Development" }];
      const once = websiteEvidencePoints(offers, onePerDomain);
      expect(websiteEvidencePoints(offers, duplicated)).toEqual(once);
      expect(once.points).toBeLessThanOrEqual(8);
    });

    it("adds bounded points transparently and never changes classification or intent", () => {
      const profile = strategy({
        products: ["SEO Services", "Business Website Development"],
        buyers: ["Retail & Wholesale"],
        locations: ["Noida"],
        keywords: ["grocery"],
      });
      const search = buildSmartSearch(
        profile,
        [],
        { icpIds: [], location: "Noida", limit: 5 },
        { sources: ["business"] }
      );
      const base = baseDraft();
      const before = evaluateEvidence(draftRow(base), profile, search, TODAY);
      const withSignals = applyWebsiteObservation(base, "Website check 2026-12-16: SEO 40/100.", before.score, [
        { domain: "seo", evidence: "SEO 40/100" },
      ]);
      const after = evaluateEvidence(draftRow(withSignals), profile, search, TODAY);
      expect(after.score).toBeGreaterThan(before.score);
      expect(after.score - before.score).toBeLessThanOrEqual(8);
      expect((after.breakdown as Record<string, number>).website).toBe(after.score - before.score);
      expect(after.classification).toBe(before.classification);
      expect(after.classification.startsWith("explicit")).toBe(false);
      expect(after.reasons.some((reason) => reason.startsWith("Website evidence:"))).toBe(true);
      // Deterministic: the same inputs always produce the same score.
      expect(evaluateEvidence(draftRow(withSignals), profile, search, TODAY).score).toBe(after.score);
    });
  });

  describe("saved-result reuse decision (raw cache vs final qualification)", () => {
    const saved = (status: string, scanned?: number) => ({
      status,
      criteria: scanned === undefined ? {} : { smart: { stats: { scanned } } },
    });

    it("reuses only complete, non-failed results", () => {
      expect(savedResultReusable(saved("no_matches", 10), false)).toBe(true);
      expect(savedResultReusable(saved("completed", 3), false)).toBe(true);
    });

    it("reprocesses failed, missing-stat and zero-scanned saved results", () => {
      expect(savedResultReusable(saved("failed", 0), false)).toBe(false);
      expect(savedResultReusable(saved("no_matches"), false)).toBe(false);
      expect(savedResultReusable(saved("no_matches", 0), false)).toBe(false);
      expect(savedResultReusable(undefined, false)).toBe(false);
    });

    it("an intentional Retry always reprocesses instead of reusing", () => {
      expect(savedResultReusable(saved("completed", 10), true)).toBe(false);
    });
  });
});
