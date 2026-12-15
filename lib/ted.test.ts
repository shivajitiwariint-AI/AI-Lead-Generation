import { describe, expect, it } from "vitest";
import {
  TED_MAX_LIMIT,
  TedError,
  normalizeTedNotice,
  searchTedNotices,
  tedExpertQuery,
} from "@/lib/ted";

const notice = {
  "publication-number": "123456-2026",
  "notice-title": { eng: "ERP implementation services", deu: "ERP-Dienstleistungen" },
  "buyer-name": { eng: ["Stadt Muster"] },
  "buyer-country": ["DEU"],
  "publication-date": "2026-12-10+01:00",
  "deadline-date-lot": ["2027-01-15+01:00"],
  "classification-cpv": ["72212424", "72212424", "48000000"],
  "notice-type": "cn-standard",
  links: { html: { ENG: "https://ted.europa.eu/en/notice/123456-2026" } },
};

const jsonResponse = (body: unknown, ok = true, status = 200) =>
  ({
    ok,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  }) as unknown as Response;

describe("TED connector", () => {
  it("builds a sanitized expert query from approved keywords", () => {
    const query = tedExpertQuery({
      keywords: ['ERP implementation', 'custom "CRM" (development)', "ERP implementation"],
      cpvCodes: ["72212424", "bad"],
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(query).toBe(
      'FT ~ ("ERP implementation" OR "custom CRM development") AND classification-cpv IN (72212424) AND PD >= 20260101 AND PD <= 20261231'
    );
    expect(query).not.toContain('"CRM"');
  });

  it("requires at least one keyword", () => {
    expect(() => tedExpertQuery({ keywords: [" ", ""] })).toThrow(TedError);
  });

  it("normalizes a TED notice without inventing missing facts", () => {
    expect(normalizeTedNotice(notice)).toEqual({
      id: "123456-2026",
      title: "ERP implementation services",
      buyer: "Stadt Muster",
      buyerCountry: "DEU",
      published: "2026-12-10",
      deadline: "2027-01-15",
      cpvCodes: ["72212424", "48000000"],
      noticeType: "cn-standard",
      category: "active_notice",
      url: "https://ted.europa.eu/en/notice/123456-2026",
    });
    const bare = normalizeTedNotice({ "publication-number": "1-2026" });
    expect(bare.buyer).toBeNull();
    expect(bare.deadline).toBeNull();
    expect(bare.url).toBe("https://ted.europa.eu/en/notice/1-2026");
  });

  it("classifies award and corrigendum notices separately from active notices", () => {
    expect(normalizeTedNotice({ ...notice, "notice-type": "can-standard" }).category).toBe("award");
    expect(normalizeTedNotice({ ...notice, "notice-type": "corr" }).category).toBe("corrigendum");
  });

  it("caps the page size and reports the official total", async () => {
    let sent: any = null;
    const result = await searchTedNotices({
      keywords: ["ERP"],
      limit: 999,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body));
        return jsonResponse({ notices: [notice], totalNoticeCount: 42 });
      }) as unknown as typeof fetch,
    });
    expect(sent.limit).toBe(TED_MAX_LIMIT);
    expect(sent.scope).toBe("ACTIVE");
    expect(result.total).toBe(42);
    expect(result.notices).toHaveLength(1);
  });

  it("fails honestly on HTTP errors and unreadable responses", async () => {
    await expect(
      searchTedNotices({ keywords: ["ERP"], fetchImpl: (async () => jsonResponse("", false, 503)) as any })
    ).rejects.toMatchObject({ code: "TED_UNAVAILABLE" });
    await expect(
      searchTedNotices({ keywords: ["ERP"], fetchImpl: (async () => jsonResponse("not json")) as any })
    ).rejects.toMatchObject({ code: "TED_INVALID" });
    await expect(
      searchTedNotices({
        keywords: ["ERP"],
        fetchImpl: (async () => jsonResponse({ notices: [{ bad: true }] })) as any,
      })
    ).rejects.toMatchObject({ code: "TED_INVALID" });
  });
});
