/**
 * Lead deduplication helpers (Advanced Discovery · lead deduplication).
 *
 * Pure and deterministic so the same rules run in the research pipeline, the
 * API and tests. Matching is tenant-scoped by the caller: these functions only
 * compare identities, they never merge records automatically.
 */

export function canonicalDomain(value?: string | null): string | null {
  if (!value) return null;
  let raw = String(value).trim().toLowerCase();
  if (!raw) return null;
  raw = raw.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "");
  raw = raw.split(/[/?#]/)[0].replace(/:\d+$/, "");
  if (!raw || raw === "localhost" || /^\d+(\.\d+){3}$/.test(raw)) return null;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(raw) ? raw : null;
}

const LEGAL_SUFFIXES =
  /\b(pvt|private|limited|ltd|llp|inc|incorporated|corp|corporation|co|company|technologies|technology|solutions|services|systems|group|enterprises?)\b/g;

/** Lowercase, drop parentheticals/legal suffixes/punctuation for comparison. */
export function normalizeOrgName(value?: string | null): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(LEGAL_SUFFIXES, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeEmail(value?: string | null): string | null {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Digits only; the last 10 digits when a country code is present. */
export function normalizePhoneDigits(value?: string | null): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export interface LeadIdentity {
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  company?: string | null;
}

export interface DuplicateAssessment {
  isDuplicate: boolean;
  /** 0..1 - exact identifiers score 1.0, fuzzy name matches stay low. */
  confidence: number;
  reasons: string[];
  sharedKeys: string[];
}

const EMPTY: DuplicateAssessment = {
  isDuplicate: false,
  confidence: 0,
  reasons: [],
  sharedKeys: [],
};

/** Token Jaccard similarity for organization names (0..1). */
export function nameSimilarity(a: string, b: string): number {
  const left = new Set(normalizeOrgName(a).split(" ").filter(Boolean));
  const right = new Set(normalizeOrgName(b).split(" ").filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of Array.from(left)) if (right.has(token)) shared++;
  return shared / (left.size + right.size - shared);
}

/**
 * Compare two lead identities. Exact email/phone/domain are strong signals;
 * a similar organization name alone is never enough to auto-merge.
 */
export function assessDuplicate(a: LeadIdentity, b: LeadIdentity): DuplicateAssessment {
  const reasons: string[] = [];
  const sharedKeys: string[] = [];
  let confidence = 0;

  const email = normalizeEmail(a.email);
  if (email && email === normalizeEmail(b.email)) {
    confidence = Math.max(confidence, 1);
    reasons.push("same email");
    sharedKeys.push(`email:${email}`);
  }
  const phone = normalizePhoneDigits(a.phone);
  if (phone && phone === normalizePhoneDigits(b.phone)) {
    confidence = Math.max(confidence, 0.95);
    reasons.push("same phone");
    sharedKeys.push(`phone:${phone}`);
  }
  const domain = canonicalDomain(a.website);
  if (domain && domain === canonicalDomain(b.website)) {
    confidence = Math.max(confidence, 0.9);
    reasons.push("same website domain");
    sharedKeys.push(`domain:${domain}`);
  }
  const nameA = normalizeOrgName(a.company);
  const nameB = normalizeOrgName(b.company);
  if (nameA && nameA === nameB) {
    confidence = Math.max(confidence, 0.7);
    reasons.push("same normalized organization name");
    sharedKeys.push(`org:${nameA}`);
  } else if (nameA && nameB) {
    const similarity = nameSimilarity(a.company ?? "", b.company ?? "");
    if (similarity >= 0.8) {
      confidence = Math.max(confidence, 0.5);
      reasons.push(`similar organization name (${Math.round(similarity * 100)}%)`);
    }
  }

  if (confidence === 0) return { ...EMPTY };
  return {
    // A fuzzy name alone (0.5) is flagged for review but not auto-deduplicated.
    isDuplicate: confidence >= 0.7,
    confidence,
    reasons,
    sharedKeys,
  };
}

export interface DuplicateCandidate<T> {
  record: T;
  identity: LeadIdentity;
}

/** Best duplicate among candidates; null when nothing matches meaningfully. */
export function bestDuplicate<T>(
  target: LeadIdentity,
  candidates: DuplicateCandidate<T>[]
): { candidate: DuplicateCandidate<T>; assessment: DuplicateAssessment } | null {
  let best: { candidate: DuplicateCandidate<T>; assessment: DuplicateAssessment } | null = null;
  for (const candidate of candidates) {
    const assessment = assessDuplicate(target, candidate.identity);
    if (!assessment.isDuplicate) continue;
    if (!best || assessment.confidence > best.assessment.confidence) {
      best = { candidate, assessment };
    }
  }
  return best;
}
