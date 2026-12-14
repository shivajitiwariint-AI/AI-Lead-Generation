import { describe, expect, it } from "vitest";
import { autoFilledFields, extractEvidence, fieldsNeedingReview, parseDate } from "@/lib/ai/evidence-extract";

const rfp = `Organization: Acme Manufacturing Pvt Ltd
Title: ERP implementation and inventory management
Location: Noida, Uttar Pradesh
Published: 2026-12-01
Closing date: 20-12-2026
Budget: INR 25,00,000
Quantity: 2 units
Eligibility: MSME registered bidders
Submission: https://tenders.acme.example/erp
Contact: procurement@acme.example

Acme Manufacturing invites proposals for ERP implementation.
Original source: https://tenders.acme.example/erp
`;

describe("parseDate", () => {
  it("parses unambiguous formats and refuses ambiguous ones", () => {
    expect(parseDate("2026-12-01")).toBe("2026-12-01");
    expect(parseDate("20-12-2026")).toBe("2026-12-20");
    expect(parseDate("20 December 2026")).toBe("2026-12-20");
    // 05/06/2026 could be May 6 or June 5 - never guess.
    expect(parseDate("05/06/2026")).toBeNull();
    expect(parseDate("31-02-2026")).toBeNull();
    expect(parseDate("no date")).toBeNull();
  });
});

describe("extractEvidence", () => {
  it("fills labelled fields with source excerpts", () => {
    const result = extractEvidence(rfp);
    expect(result.organization.value).toBe("Acme Manufacturing Pvt Ltd");
    expect(result.title.value).toBe("ERP implementation and inventory management");
    expect(result.location.value).toBe("Noida, Uttar Pradesh");
    expect(result.published.value).toBe("2026-12-01");
    expect(result.deadline.value).toBe("2026-12-20");
    expect(result.budget.value).toContain("25,00,000");
    expect(result.currency.value).toBe("INR");
    expect(result.eligibility.value).toMatch(/MSME/);
    expect(result.channel.value).toMatch(/tenders\.acme|procurement@acme/);
    expect(result.organization.excerpt).toContain("Acme Manufacturing");
  });

  it("leaves unknown fields empty instead of inventing them", () => {
    const result = extractEvidence("Organization: Foo Ltd\nWe need a CRM.");
    expect(result.published.value).toBeNull();
    expect(result.published.kind).toBe("missing");
    expect(result.budget.value).toBeNull();
    expect(result.quantity.value).toBeNull();
    expect(result.deadline.value).toBeNull();
  });

  it("classifies explicit buyer demand separately from a plain listing", () => {
    const explicit = extractEvidence("Acme invites proposals for ERP implementation. Closing date: 2026-12-20");
    expect(explicit.explicitDemand.value).toBe("true");
    expect(explicit.explicitDemand.kind).toBe("verified_source");

    const listing = extractEvidence("Top 10 companies for sale - business directory listing");
    expect(listing.explicitDemand.value).toBe("false");
    expect(listing.explicitDemand.kind).toBe("inferred");
    expect(listing.sourceType.value).toBe("business");

    const unclear = extractEvidence("Organization: Foo Ltd");
    expect(unclear.explicitDemand.kind).toBe("missing");
  });

  it("marks conflicting deadlines instead of choosing one", () => {
    const result = extractEvidence("Closing date: 2026-12-20\nDeadline: 2026-12-28");
    expect(result.deadline.kind).toBe("conflict");
    expect(result.deadline.alternatives).toHaveLength(2);
  });

  it("flags cancellation language and reports fill/review sets", () => {
    const result = extractEvidence("Tender for supply of pumps. This tender is withdrawn.\nClosing date: 2026-12-20");
    expect(result.withdrawn.value).toBe("true");
    expect(autoFilledFields(result)).toContain("deadline");
    expect(autoFilledFields(result)).not.toContain("budget");
    expect(fieldsNeedingReview(result)).toEqual(expect.arrayContaining(["sourceType", "withdrawn"]));
  });

  it("keeps the provided source URL and ignores unsafe schemes", () => {
    expect(extractEvidence("Requirement text", { sourceUrl: "https://buyer.example/rfp/1" }).url.value).toBe(
      "https://buyer.example/rfp/1"
    );
    expect(extractEvidence("Contact http://insecure.example/x").url.value).toBeNull();
  });
});
