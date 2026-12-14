import { assessDuplicate, normalizeOrgName } from "@/lib/lead-dedupe";
import { isOpenLeadStatus } from "@/lib/lead-status";

/**
 * Lead merge planning.
 *
 * Pure: it decides which values a merged primary lead keeps, where two records
 * disagree (conflicts need a human decision) and never mutates its inputs.
 * The transactional merge itself is a separate, audited operation.
 */

export interface MergeableLead {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  website?: string | null;
  industry?: string | null;
  location?: string | null;
  requirement?: string | null;
  status?: string | null;
  score?: number | null;
  ownerId?: string | null;
  dealValue?: unknown;
  createdAt?: Date | string | null;
}

export interface MergeConflict {
  field: string;
  primary: string;
  duplicate: string;
  duplicateId: string;
}

export interface MergePlan {
  primaryId: string;
  duplicateIds: string[];
  fields: Record<string, unknown>;
  conflicts: MergeConflict[];
  /** Values only present on duplicates (filled into the primary). */
  filledFromDuplicates: string[];
}

const TEXT_FIELDS = [
  "email",
  "phone",
  "company",
  "website",
  "industry",
  "location",
  "requirement",
  "ownerId",
] as const;

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function numeric(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

const STATUS_RANK: Record<string, number> = {
  new: 1,
  unreviewed: 2,
  qualified: 3,
  contacted: 4,
  replied: 5,
  meeting_scheduled: 6,
  proposal: 7,
  nurture: 8,
};

function furthestOpenStatus(statuses: string[]): string | null {
  let best: string | null = null;
  for (const status of statuses) {
    if (!isOpenLeadStatus(status)) continue;
    if (!best || (STATUS_RANK[status] ?? 0) > (STATUS_RANK[best] ?? 0)) best = status;
  }
  return best;
}

/**
 * Plan a merge. Rules:
 *  - the primary's non-empty values win;
 *  - empty primary fields are filled from the first duplicate that has them;
 *  - disagreements are reported as conflicts (never resolved silently);
 *  - pipeline status keeps the furthest-along record, score and deal value
 *    take the maximum recorded value.
 */
export function planLeadMerge(primary: MergeableLead, duplicates: MergeableLead[]): MergePlan {
  const fields: Record<string, unknown> = { name: primary.name };
  const conflicts: MergeConflict[] = [];
  const filledFromDuplicates: string[] = [];

  for (const field of TEXT_FIELDS) {
    const primaryValue = text(primary[field]);
    fields[field] = primaryValue || null;
    for (const duplicate of duplicates) {
      const duplicateValue = text(duplicate[field]);
      if (!duplicateValue) continue;
      if (!primaryValue && !fields[field]) {
        fields[field] = duplicateValue;
        filledFromDuplicates.push(`${field} from ${duplicate.id}`);
      } else if (primaryValue && duplicateValue.toLowerCase() !== primaryValue.toLowerCase()) {
        conflicts.push({
          field,
          primary: primaryValue,
          duplicate: duplicateValue,
          duplicateId: duplicate.id,
        });
      }
    }
  }

  // Status: keep the furthest-along active status; a closed primary wins.
  const all = [primary, ...duplicates];
  const statuses = all.map((lead) => text(lead.status)).filter(Boolean);
  const primaryStatus = text(primary.status);
  fields.status =
    primaryStatus && !isOpenLeadStatus(primaryStatus)
      ? primaryStatus
      : furthestOpenStatus(statuses) ?? (primaryStatus || statuses[0] || "new");

  fields.score = Math.max(0, ...all.map((lead) => numeric(lead.score) ?? 0));
  const dealValues = all.map((lead) => numeric(lead.dealValue)).filter((n): n is number => n !== null);
  fields.dealValue = dealValues.length ? Math.max(...dealValues) : null;

  return {
    primaryId: primary.id,
    duplicateIds: duplicates.map((duplicate) => duplicate.id),
    fields,
    conflicts,
    filledFromDuplicates,
  };
}

export interface DuplicateGroup {
  /** Highest-confidence pair first; the group is not an automatic merge. */
  leads: Array<Pick<MergeableLead, "id" | "name" | "company" | "email" | "phone" | "website" | "status">>;
  confidence: number;
  reasons: string[];
}

/**
 * Group likely duplicates for manual review. Only pairs the engine already
 * considers duplicates (confidence >= 0.7) are grouped; similar names alone
 * are not.
 */
export function findDuplicateGroups(leads: MergeableLead[], limit = 50): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const seenPairs = new Set<string>();
  for (let i = 0; i < leads.length; i++) {
    for (let j = i + 1; j < leads.length; j++) {
      const a = leads[i];
      const b = leads[j];
      const pairKey = [a.id, b.id].sort().join("|");
      if (seenPairs.has(pairKey)) continue;
      const assessment = assessDuplicate(a, b);
      if (!assessment.isDuplicate) continue;
      seenPairs.add(pairKey);
      groups.push({
        leads: [a, b].map((lead) => ({
          id: lead.id,
          name: lead.name,
          company: lead.company ?? null,
          email: lead.email ?? null,
          phone: lead.phone ?? null,
          website: lead.website ?? null,
          status: lead.status ?? null,
        })),
        confidence: assessment.confidence,
        reasons: assessment.reasons,
      });
    }
  }
  return groups.sort((a, b) => b.confidence - a.confidence).slice(0, limit);
}

/** Organization key used to keep unrelated companies apart during review. */
export function reviewCompanyKey(lead: MergeableLead): string {
  return normalizeOrgName(lead.company);
}
