/**
 * Deterministic evidence extraction for the Evidence Search auto-fill.
 *
 * Extracts only explicit, labelled facts from pasted requirement text and
 * keeps the supporting excerpt. Missing information stays null - it is never
 * invented. Fields are classified so the UI can show what is a verified source
 * fact, an inference, missing, or conflicting.
 */

export type ExtractionKind = "verified_source" | "inferred" | "missing" | "conflict";

export interface ExtractedField {
  value: string | null;
  kind: ExtractionKind;
  excerpt: string | null;
  alternatives?: Array<{ value: string; excerpt: string }>;
}

export interface ExtractedEvidence {
  sourceType: ExtractedField;
  organization: ExtractedField;
  buyerIndustry: ExtractedField;
  title: ExtractedField;
  url: ExtractedField;
  location: ExtractedField;
  published: ExtractedField;
  deadline: ExtractedField;
  budget: ExtractedField;
  currency: ExtractedField;
  quantity: ExtractedField;
  eligibility: ExtractedField;
  channel: ExtractedField;
  integrationRequirements: ExtractedField;
  summary: ExtractedField;
  explicitDemand: ExtractedField;
  withdrawn: ExtractedField;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function missing(): ExtractedField {
  return { value: null, kind: "missing", excerpt: null };
}

function known(value: string | null, excerpt: string | null, kind: ExtractionKind = "verified_source"): ExtractedField {
  if (!value || !value.trim()) return missing();
  return { value: value.trim(), kind, excerpt };
}

/** All distinct labelled values; more than one becomes a conflict, never a guess. */
function labelledField(text: string, labels: string[]): ExtractedField {
  const hits: Array<{ value: string; excerpt: string }> = [];
  for (const label of labels) {
    const pattern = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, "gim");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const value = match[1].trim().slice(0, 300);
      if (value) hits.push({ value, excerpt: match[0].trim().slice(0, 300) });
    }
  }
  const unique = Array.from(new Map(hits.map((hit) => [hit.value.toLowerCase(), hit])).values());
  if (unique.length === 0) return missing();
  if (unique.length > 1) {
    return { value: unique[0].value, kind: "conflict", excerpt: unique[0].excerpt, alternatives: unique };
  }
  return known(unique[0].value, unique[0].excerpt);
}

/** Parse one date to YYYY-MM-DD; null when ambiguous or invalid (never guesses). */
export function parseDate(raw: string): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  let year = 0, month = 0, day = 0;
  let match = text.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (match) {
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
  } else if ((match = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/))) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    year = Number(match[3]);
    // Indian convention dd-mm-yyyy, but only when unambiguous.
    if (first > 12 && second <= 12) { day = first; month = second; }
    else if (second > 12) { day = second; month = first; }
    else return null;
  } else if ((match = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b/))) {
    day = Number(match[1]);
    year = Number(match[3]);
    month = MONTHS[match[2].slice(0, 3).toLowerCase()] ?? 0;
  } else {
    return null;
  }
  if (!year || !month || !day || month > 12 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function dateField(text: string, labels: string[]): ExtractedField {
  const hits: Array<{ value: string; excerpt: string }> = [];
  for (const label of labels) {
    const pattern = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, "gim");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const value = parseDate(match[1]);
      if (value) hits.push({ value, excerpt: match[0].trim().slice(0, 300) });
    }
  }
  const unique = Array.from(new Map(hits.map((hit) => [hit.value, hit])).values());
  if (unique.length === 0) return missing();
  if (unique.length > 1) {
    return { value: unique[0].value, kind: "conflict", excerpt: unique[0].excerpt, alternatives: unique };
  }
  return known(unique[0].value, unique[0].excerpt);
}

function budgetField(text: string): { budget: ExtractedField; currency: ExtractedField } {
  const pattern =
    /(?:budget|tender value|contract value|estimated value|estimate|amount)\s*[:\-]?\s*(?:(INR|USD|EUR|GBP|AED|₹|\$|€|£)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(crore|lakh|million)?/gi;
  const hits: Array<{ amount: string; currency: string; excerpt: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const symbol = match[1] ?? "";
    const currency =
      symbol === "₹" ? "INR" : symbol === "$" ? "USD" : symbol === "€" ? "EUR" : symbol === "£" ? "GBP" : symbol.toUpperCase();
    hits.push({
      amount: `${match[2]}${match[3] ? ` ${match[3]}` : ""}`.trim(),
      currency: currency || "INR",
      excerpt: match[0].replace(/\s+/g, " ").trim().slice(0, 200),
    });
  }
  const unique = Array.from(new Map(hits.map((hit) => [`${hit.amount}/${hit.currency}`, hit])).values());
  if (unique.length === 0) return { budget: missing(), currency: missing() };
  const currencies = Array.from(new Set(unique.map((hit) => hit.currency)));
  if (unique.length > 1 || currencies.length > 1) {
    return {
      budget: {
        value: unique[0].amount,
        kind: "conflict",
        excerpt: unique[0].excerpt,
        alternatives: unique.map((hit) => ({ value: hit.amount, excerpt: hit.excerpt })),
      },
      currency: {
        value: unique[0].currency,
        kind: "conflict",
        excerpt: unique[0].excerpt,
        alternatives: unique.map((hit) => ({ value: hit.currency, excerpt: hit.excerpt })),
      },
    };
  }
  return {
    budget: known(unique[0].amount, unique[0].excerpt),
    currency: known(unique[0].currency, unique[0].excerpt),
  };
}

const EXPLICIT_DEMAND =
  /\b(requires?|required|seeking|invites? (?:proposals?|bids?|tenders?|quotations?)|request(?:ing)? (?:a )?proposal|please (?:share|send) (?:your )?proposal|request for (?:proposal|quotation|quote|information)|rfp|rfq|tender|expression of interest|eoi|procurement of|bid for|supply of|purchase of)\b/i;
const LISTING = /\b(directory|listings?|for sale|top \d+ companies|best \d+)\b/i;
const WITHDRAWN = /\b(cancelled|canceled|withdrawn|revoked|cancellation notice)\b/i;
const SOURCE_TYPES: Array<{ type: string; pattern: RegExp }> = [
  { type: "tender", pattern: /\btender\b/i },
  { type: "rfp", pattern: /\b(request for proposal|rfp)\b/i },
  { type: "request", pattern: /\b(rfq|request for quotation|requirement|requires?)\b/i },
  { type: "procurement", pattern: /\bprocurement\b/i },
  { type: "notice", pattern: /\b(public notice|corrigendum|notice inviting)\b/i },
  { type: "inbound", pattern: /\b(enquiry|inquiry|requested via (?:our )?website)\b/i },
];

/** Extract evidence fields from pasted text. Never invents values. */
export function extractEvidence(text: string, options: { sourceUrl?: string } = {}): ExtractedEvidence {
  const raw = String(text ?? "");
  const organization = labelledField(raw, ["organization", "organisation", "company", "buyer", "issuer", "department"]);
  const buyerIndustry = labelledField(raw, ["buyer industry", "industry", "sector"]);
  const title = labelledField(raw, ["title", "subject", "requirement", "requirement title", "tender name", "project"]);
  const location = labelledField(raw, ["location", "city", "state", "place of work", "delivery location"]);
  const eligibility = labelledField(raw, ["eligibility", "qualification", "bidder eligibility"]);
  const channel = labelledField(raw, ["contact", "submission", "submit to", "channel", "email", "portal", "permitted channel"]);
  const quantity = labelledField(raw, ["quantity", "qty", "number of units"]);
  const integrationRequirements = labelledField(raw, [
    "integration requirements",
    "integrations",
    "integration",
    "technical requirements",
    "system integration",
  ]);
  const urlMatch = raw.match(/https:\/\/[^\s<>"')]+/);
  const url = options.sourceUrl ?? urlMatch?.[0] ?? null;
  const { budget, currency } = budgetField(raw);
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !/^[A-Za-z][A-Za-z /&()-]{1,40}\s*[:\-]\s+/.test(line)) ?? "";
  const titleValue =
    title.kind !== "missing"
      ? title
      : firstLine && firstLine.length <= 200
        ? known(firstLine, firstLine)
        : missing();
  const sourceType = SOURCE_TYPES.find((entry) => entry.pattern.test(raw))?.type ?? (LISTING.test(raw) ? "business" : "request");
  const explicit = EXPLICIT_DEMAND.test(raw) ? true : LISTING.test(raw) ? false : null;
  // Prefer a paragraph with buying language; never synthesize a summary.
  const paragraphs = raw.split(/\r?\n\s*\r?\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  const summaryText =
    paragraphs.find((part) => EXPLICIT_DEMAND.test(part)) ??
    paragraphs[0] ??
    raw.replace(/\s+/g, " ").trim();
  const summary = summaryText.slice(0, 500) || null;

  return {
    sourceType: known(sourceType, null, "inferred"),
    organization,
    buyerIndustry,
    title: titleValue,
    url: url ? known(url, urlMatch ? urlMatch[0] : null) : missing(),
    location,
    published: dateField(raw, ["published", "publication date", "published on", "issue date", "posted"]),
    deadline: dateField(raw, ["closing", "closing date", "deadline", "last date", "bid due", "submission deadline", "due date"]),
    budget,
    currency,
    quantity,
    eligibility,
    channel,
    integrationRequirements,
    summary: summary ? known(summary, summary.slice(0, 160)) : missing(),
    explicitDemand:
      explicit === null
        ? missing()
        : { value: String(explicit), kind: explicit ? "verified_source" : "inferred", excerpt: explicit ? "Buyer demand language found" : "Listing-style text" },
    withdrawn: {
      value: String(WITHDRAWN.test(raw)),
      kind: "inferred",
      excerpt: WITHDRAWN.test(raw) ? "Cancellation/withdrawal language found" : null,
    },
  };
}

/** Consistency warnings that must be resolved manually before approval. */
export function extractionWarnings(evidence: ExtractedEvidence): string[] {
  const warnings: string[] = [];
  const published = evidence.published.value;
  const deadline = evidence.deadline.value;
  if (published && deadline && published > deadline) {
    warnings.push("Published date is after the closing date - check both dates.");
  }
  if (evidence.withdrawn.value === "true" && evidence.explicitDemand.value === "true") {
    warnings.push("The source combines demand language with cancellation language - confirm the current status.");
  }
  for (const [field, value] of Object.entries(evidence)) {
    if (value.kind === "conflict") warnings.push(`${field} has conflicting values - choose one manually.`);
  }
  if (evidence.organization.kind === "missing") warnings.push("Organization was not found; enter it manually.");
  if (evidence.title.kind === "missing") warnings.push("Requirement title was not found; enter it manually.");
  return warnings;
}

/** Field names the extractor filled (anything not missing). */
export function autoFilledFields(evidence: ExtractedEvidence): string[] {
  return Object.entries(evidence)
    .filter(([, value]) => value.kind !== "missing")
    .map(([key]) => key);
}

/** Field names needing a human decision (conflict or inference). */
export function fieldsNeedingReview(evidence: ExtractedEvidence): string[] {
  return Object.entries(evidence)
    .filter(([, value]) => value.kind === "conflict" || value.kind === "inferred")
    .map(([key]) => key);
}
