# Evidence-Based Website Qualification (deterministic scoring)

Date: 2026-12-16. Scope: completes the previously approved evidence-based
website qualification requirement. Reuses the existing Lighthouse probe
output, the existing Ollama extraction (explanations only) and the existing
qualification engine. No new modules, queues or credentials.

## Rules

1. **Signals come from measurements only** (`websiteProblemSignals` in
   `lib/ai/smart-discovery.ts`). The Lighthouse result is reduced to at most
   **one signal per domain** (performance, seo, accessibility,
   best-practices) using:
   - performance: Performance score < 90, LCP > 2500 ms, TBT > 200 ms, or a
     failed probe audit attributed to performance;
   - seo / accessibility / best-practices: category score < 90 or a failed
     probe audit attributed to that domain (fixed audit→domain map).
   A site that could not be loaded yields **no signals** (nothing measured).
   The observation summary text is never parsed - so no keyword can create a
   problem.
2. **Capability matching, not keyword matching** (`websiteEvidencePoints` in
   `lib/ai/discovery-strategy.ts`): a signal can score only for an approved
   offer whose declared name/keywords/features match that problem domain
   (e.g. "SEO Services" for SEO problems; a generic web offer such as
   "Business Website Development" matches any measured domain at a lower
   weight). The observation text is never matched.
3. **Bounded and explainable**:
   - specific capability match: **+3**; generic web capability: **+1**;
   - **one award per domain** (no duplicate scoring of the same observation);
   - total cap **8** points per record;
   - every award produces a reason line:
     `Website evidence: <measured facts> matches approved offer "<name>" (+N); potential prospect only - no buying intent implied`.
4. **Transparent**: the points are a separate `breakdown.website` component,
   visible next to the preliminary score and the factual observation. The
   approved threshold (60) is unchanged.
5. **No intent inflation**: signals never touch `explicit`, `withdrawn` or the
   classification - directory records stay `inferred`. The AI (Ollama) may
   explain evidence but never adds points; the mapping is deterministic.
6. **Healthy site, no points**: no signal → no website points, so a healthy
   website can never receive improvement points without supporting evidence.

## Requirement mapping

| Requirement | Implementation |
|---|---|
| No points merely for completing an audit | points require measured signals; healthy result → 0 (tested) |
| No artificial keyword matches | signals from scores/metrics/audit ids; offers matched by declared capability (tested) |
| No fabricated website problems | unavailable site → no signals; only measured facts in evidence (tested) |
| No duplicate scoring of the same observation | one signal per domain; repeated domains de-duplicated (tested) |
| No automatic classification as confirmed buying intent | classification untouched; reason states "no buying intent implied" (tested) |
| Preserve industry/location/authorization/eligibility filters | those filters run before scoring and are untouched |
| Preserve threshold 60 | no change to `plan.qualification.minimum` |
| Explain every adjustment | reason line + `breakdown.website` |
| Deterministic; AI cannot raise scores | pure functions; Ollama output never feeds points |
| Healthy website gets no improvement points | all category scores ≥ 90 with no failed audits → no signal (tested) |

## Validation

- Unit tests (`lib/ai/smart-discovery.test.ts`): healthy → no signals/points;
  unavailable → no signals; one signal per domain; capability-specific vs
  generic vs unmatched offers; duplicate observations score once; cap ≤ 8;
  `evaluateEvidence` adds exactly `breakdown.website` points, keeps the
  classification non-explicit, and is deterministic.
- Full suite and browser regression: see
  `docs/SMART_DISCOVERY_REUSE_FIX_REPORT.md` and the master tracker.
