// Client-safe helpers to turn code-style values (AI_WITH_APPROVAL,
// load_context, ACTIVE, meeting_scheduled…) into plain words for display.
// Identifiers users need verbatim (model keys, slugs, emails) are NOT
// passed through these — only status/mode/message text.

const ACRONYMS = new Set([
  "AI", "API", "CSV", "SMTP", "LLM", "URL", "ID", "SMS", "CRM", "SEO", "KPI", "ROI", "OK", "IBM",
  "CEO", "CTO", "USA", "UK", "EU", "HR", "IT", "QA", "PDF", "UTC", "GMT", "FAQ",
]);

const KNOWN_CODES: Record<string, string> = {
  AI_WITH_APPROVAL: "AI with approval",
  FULLY_AI_AUTOMATED: "Fully AI automated",
  FULLY_MANUAL: "Fully manual",
};

// (STATUS_WORDS intentionally not curated: any non-acronym ALL-CAPS word
// in a user message is treated as code-style and humanized.)

function capitalize(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : word;
}

function humanizeToken(token: string, capitalizeFirst: boolean): string {
  const known = KNOWN_CODES[token.toUpperCase()];
  if (known) {
    if (!capitalizeFirst && !known.startsWith("AI")) return known[0].toLowerCase() + known.slice(1);
    return known;
  }
  return token
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w, i) => {
      const up = w.toUpperCase();
      if (ACRONYMS.has(up)) return up;
      const lower = w.toLowerCase();
      return i === 0 && capitalizeFirst ? capitalize(lower) : lower;
    })
    .join(" ");
}

/** "AI_WITH_APPROVAL" → "AI with approval"; "meeting_scheduled" → "Meeting scheduled". */
export function humanizeCode(value: string | null | undefined): string {
  if (!value) return "";
  return humanizeToken(value.trim(), true);
}

/** "shivaji group" → "Shivaji Group" (each word capitalized, acronyms kept). */
export function titleCaseWords(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .trim()
    .split(/\s+/)
    .map((w) => {
      const up = w.toUpperCase();
      if (ACRONYMS.has(up)) return up;
      // Preserve existing internal capitals (e.g. McDonald, iPhone -> iPhone stays)
      if (/[A-Z]/.test(w.slice(1)) && !/^[A-Z]+$/.test(w)) return w;
      return capitalize(w.toLowerCase());
    })
    .join(" ");
}

function atSentenceStart(text: string, offset: number): boolean {
  if (offset === 0) return true;
  const before = text.slice(Math.max(0, offset - 3), offset);
  return /(^|[.!?:…]\s|-\s|—\s|\(\s)$/.test(before) || /[.!?:]\s$/.test(text.slice(0, offset));
}

/**
 * Humanize code-style tokens inside a sentence:
 * "Mode: AI_WITH_APPROVAL." → "Mode: AI with approval."
 * "Status is ACTIVE." → "Status is active."
 */
export function humanizeMessage(text: string | null | undefined): string {
  if (!text) return "";
  let out = text.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (tok, offset) =>
    humanizeToken(tok, atSentenceStart(text, offset as number))
  );
  out = out.replace(/\b[A-Z]{2,}\b/g, (w, offset) => {
    if (ACRONYMS.has(w)) return w;
    const lower = w.toLowerCase();
    return atSentenceStart(out, offset as number) ? capitalize(lower) : lower;
  });
  return out;
}

/**
 * Humanize a stored workflow summary ("discover: … | load_context: Mode: …").
 * Drops the internal load_context segment and humanizes step prefixes and
 * code tokens. Legacy rows in the DB benefit too. Returns "" if nothing
 * user-meaningful remains.
 */
export function humanizeRunSummary(summary: string | null | undefined): string {
  if (!summary) return "";
  return summary
    .split(" | ")
    .map((s) => s.trim())
    .filter((s) => s && !/^load_context\s*:/i.test(s))
    .map((seg) => {
      const m = seg.match(/^([a-z][a-z0-9_]*)\s*:\s*(.*)$/);
      const body = m ? `${humanizeCode(m[1])}: ${m[2]}` : seg;
      return humanizeMessage(body);
    })
    .filter(Boolean)
    .join(" · ");
}
