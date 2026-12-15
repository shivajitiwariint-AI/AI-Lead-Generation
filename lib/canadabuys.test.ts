import { describe, expect, it } from "vitest";
import { canadaBuysNoticesToEntries, parseCanadaBuysCsv, parseCsv } from "./canadabuys";

const header = [
  "title-titre-eng",
  "referenceNumber-numeroReference",
  "publicationDate-datePublication",
  "tenderClosingDate-appelOffresDateCloture",
  "tenderStatus-appelOffresStatut-eng",
  "gsinDescription-nibsDescription-eng",
  "noticeType-avisType-eng",
  "regionsOfOpportunity-regionAppelOffres-eng",
  "contractingEntityName-nomEntitContractante-eng",
  "contactInfoEmail-informationsContactCourriel",
  "noticeURL-URLavis-eng",
  "tenderDescription-descriptionAppelOffres-eng",
].join(",");

const row = (over: Partial<Record<string, string>> = {}) => {
  const base: Record<string, string> = {
    "title-titre-eng": "Website development for municipal services",
    "referenceNumber-numeroReference": "REF-1",
    "publicationDate-datePublication": "2026-12-01",
    "tenderClosingDate-appelOffresDateCloture": "2027-01-20T14:00:00",
    "tenderStatus-appelOffresStatut-eng": "Open",
    "gsinDescription-nibsDescription-eng": "Computer services",
    "noticeType-avisType-eng": "Request for Proposal",
    "regionsOfOpportunity-regionAppelOffres-eng": "Ontario",
    "contractingEntityName-nomEntitContractante-eng": "City of Example",
    "contactInfoEmail-informationsContactCourriel": "person@example.ca",
    "noticeURL-URLavis-eng": "https://www.merx.com/public/solicitations/123/abstract?language=EN",
    "tenderDescription-descriptionAppelOffres-eng": "Design, build and support public websites. Contact: person@example.ca for details.",
    ...over,
  };
  return Object.values(base)
    .map((v) => `"${String(v).replace(/"/g, '""')}"`)
    .join(",");
};

describe("canadabuys csv connector", () => {
  const today = "2026-12-15";

  it("parses quoted CSV with embedded commas", () => {
    const parsed = parseCsv(`${header}\n${row()}`);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]["title-titre-eng"]).toBe("Website development for municipal services");
  });

  it("keeps open keyword matches and never exposes contact data", () => {
    const csv = [header, row()].join("\n");
    const out = parseCanadaBuysCsv(csv, ["website"], today);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      buyer: "City of Example",
      buyerCountry: "CA",
      deadline: "2027-01-20",
      value: null,
      classification: "Computer services",
    });
    expect(JSON.stringify(out)).not.toMatch(/person@example\.ca/);
    expect(JSON.stringify(out)).not.toMatch(/contactInfo/i);
  });

  it("excludes closed, expired and keyword misses", () => {
    const closed = row({ "tenderStatus-appelOffresStatut-eng": "Closed" });
    const expired = row({ "referenceNumber-numeroReference": "REF-2", "tenderClosingDate-appelOffresDateCloture": "2026-01-01T00:00:00" });
    const miss = row({ "referenceNumber-numeroReference": "REF-3", "title-titre-eng": "Road paving", "tenderDescription-descriptionAppelOffres-eng": "Asphalt works." });
    const out = parseCanadaBuysCsv([header, closed, expired, miss].join("\n"), ["website"], today);
    expect(out).toEqual([]);
  });

  it("maps entries with buyer, region and closing date", () => {
    const out = parseCanadaBuysCsv([header, row()].join("\n"), ["website"], today);
    const entries = canadaBuysNoticesToEntries(out);
    expect(entries[0].organization).toBe("City of Example");
    expect(entries[0].summary).toMatch(/Location: Ontario, Canada/);
    expect(entries[0].summary).toMatch(/Closing date: 2027-01-20/);
    expect(entries[0].summary).not.toMatch(/person@example\.ca/);
  });
});
