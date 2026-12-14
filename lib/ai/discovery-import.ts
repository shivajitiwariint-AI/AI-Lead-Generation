import { evidenceInput, normalize, type Evidence } from "./discovery-strategy";

export const csvHeaders =
  "company,industry,location,url,title,evidence,kind,explicit,published,deadline,withdrawn";
const allowed = new Set([...csvHeaders.split(","), "quantity", "budget", "eligibility", "contactChannel"]);
/** No spreadsheet evaluation, HTML, remote fetch or contact enrichment. Validate the whole batch before writing. */
export function parseEvidenceCSV(csv: string): Evidence[] {
  if (csv.length > 100000) throw new Error("CSV too large");
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  const text = csv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === "," || c === "\n") {
      row.push(field.trim());
      field = "";
      closed = false;
      if (row.length > allowed.size) throw new Error("Extra column");
      if (c === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (closed || (c === '"' && field)) throw new Error("Invalid quoting");
    else if (c === '"') quoted = true;
    else field += c;
  }
  const keys = rows.shift() ?? [];
  if (
    quoted ||
    !rows.length ||
    rows.length > 20 ||
    keys.length !== new Set(keys).size ||
    keys.some((k) => !allowed.has(k))
  )
    throw new Error("Invalid columns or row count");
  return rows.map((values) => {
    if (values.length !== keys.length || values.some((v) => /^[=+@-]/.test(v)))
      throw new Error("Invalid CSV row");
    const raw = Object.fromEntries(keys.flatMap((k, i) => (values[i] ? [[k, values[i]]] : [])));
    if (!["true", "false"].includes(raw.explicit) || !["true", "false", undefined].includes(raw.withdrawn))
      throw new Error("Invalid boolean");
    return evidenceInput.parse({
      ...raw,
      explicit: raw.explicit === "true",
      withdrawn: raw.withdrawn === "true",
      imported: true,
      authorized: true,
    });
  });
}

// Text supplied by the owner is inert. Match only current catalogue names; never run instructions or auto-approve.
export function reviewWebsite(
  website: string,
  page: string,
  excerpt: string,
  products: string[],
  signals: string[],
) {
  const source = new URL(page);
  const domain = (url: URL) => url.hostname.replace(/^www\./, "");
  if (
    source.protocol !== "https:" ||
    source.username ||
    source.password ||
    source.search ||
    source.hash ||
    domain(source) !== domain(new URL(website)) ||
    excerpt.length < 30 ||
    excerpt.length > 12000
  )
    throw new Error("Use an authorized page on the registered website.");
  const copy = " " + normalize(excerpt) + " ";
  const match = (value: string) => !!normalize(value) && copy.includes(" " + normalize(value) + " ");
  const suggestions: {
    type: string;
    name: string;
    price?: string;
    currency?: string;
    availability?: string;
    description?: string;
  }[] = [];
  // Optional first-party Schema.org export. No URL dereferencing, code or HTML interpretation.
  if (/^\s*[[{]/.test(excerpt)) {
    const parsed = JSON.parse(excerpt);
    const nodes = Array.isArray(parsed) ? parsed : (parsed?.["@graph"] ?? [parsed]);
    const clean = (s: unknown, max = 100) =>
      typeof s === "string" && s.length <= max && !/[<>]/.test(s) ? s.trim() : undefined;
    if (Array.isArray(nodes))
      for (const node of nodes.slice(0, 20)) {
        const type = node?.["@type"];
        const name = clean(node?.name);
        if (!name || !["Product", "Service", "SoftwareApplication", "Organization"].includes(type))
          continue;
        const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        const price = typeof offer?.price === "number" ? String(offer.price) : clean(offer?.price);
        suggestions.push({
          type,
          name,
          description: clean(node.description, 500),
          price,
          currency: clean(offer?.priceCurrency, 5),
          availability: clean(offer?.availability),
        });
      }
  }
  return {
    page: source.href,
    suggestions,
    mentioned: products.filter(match),
    unconfirmed: products.filter((p) => !match(p)),
    signals: signals.filter(match),
    reviewRequired: true,
  };
}
