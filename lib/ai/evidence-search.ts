import {
  canonicalUrl,
  companyKey,
  evaluateEvidence,
  planSearch,
  type Evidence,
  type Search,
  type Strategy,
} from "./discovery-strategy";

export type EvidenceRecord = { id: string; existingLead?:boolean; row: Evidence };
export function searchEvidence(
  profile: Strategy,
  input: Search,
  records: EvidenceRecord[],
  leads: { company: string | null; sourceUrl: string | null }[],
  now = new Date(),
) {
  const plan = planSearch(profile, input);
  const names = new Set(leads.map((l) => companyKey(l.company ?? "")).filter(Boolean));
  const batch=new Set<string>();
  const urls = new Set<string>();
  for (const lead of leads) {
    try {
      if (lead.sourceUrl) urls.add(canonicalUrl(lead.sourceUrl));
    } catch {
      /* legacy free text */
    }
  }
  const rejected: Record<string, number> = {};
  const duplicates: Array<{ id: string; company: string; reason: string }> = [];
  const reject = (reason: string) => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };
  const ranked = records
    .slice(0, plan.maxCandidates)
    .map(({ id, row,existingLead }) => ({
      existingLead:!!existingLead,
      id,
      ...row,
      ...evaluateEvidence(row, profile, input, now.toISOString().slice(0, 10)),
    }))
    .sort((a, b) => b.score - a.score);
  const matches = ranked.filter((item) => {
    if (item.reject) {
      reject(item.reject);
      return false;
    }
    const key = companyKey(item.company);
    const url = item.existingLead?item.url:canonicalUrl(item.url);
    if ((!item.existingLead && names.has(key)) || batch.has(key) || urls.has(url)) {
      reject("duplicate");
      duplicates.push({
        id: item.id,
        company: item.company,
        reason:
          item.existingLead || names.has(key)
            ? "Already in CRM or this search"
            : batch.has(key)
              ? "Duplicate organization in this search"
              : "Duplicate source URL",
      });
      return false;
    }
    batch.add(key);
    urls.add(url);
    return true;
  });
  return {
    matches: matches.slice(0, input.limit),
    diagnostics: {
      source: records.some(r=>r.existingLead)?"First-party CRM enquiries and reviewed evidence":"Owner-reviewed evidence",
      queries: plan.queries,
      industry: profile.industry,
      strategyVersion: profile.version,
      mode: input.mode,
      candidates: ranked.length,
      rejected,
      duplicates,
      qualified: matches.length,
      maxAccepted: plan.maxAccepted,
      truncated: records.length > plan.maxCandidates,
      apiCalls: 0,
      aiCalls: 0,
      tokens: 0,
      costINR: 0,
      billing: "No external calls",
      checkedAt: now.toISOString(),
    },
    status: !records.length ? "provider_unavailable" : !matches.length ? "no_matches" : "completed",
    reason: !records.length
      ? "No approved evidence in this workspace."
      : !matches.length
        ? "No eligible evidence. Review the rejection counts and filters."
        : null,
  };
}
