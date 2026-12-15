# Discovery Matching Accuracy Report

Date: 2026-12-15
Scope: product keyword matching, buyer/requirement distinctions and rejection honesty in the evidence engine
Status: One confirmed defect fixed; remaining classification gaps documented

## 1. Confirmed defect: stop words counted as product matchesProduction results showed:

```
Matched product "Custom CRM and ERP" on: and
```

Cause: `evaluateEvidence` fell back to individual product-name tokens and only required a length of three characters. `and` (and similar glue words) therefore matched almost any requirement text and awarded product points.

Fix in `lib/ai/discovery-strategy.ts`:

- `PRODUCT_STOP_WORDS` covers glue words and generic nouns (`and`, `the`, `for`, `with`, `software`, `services`, `solutions`, `system`, ...).
- `productTokens(name)` normalizes the product name and removes stop words.
- Token matching now uses `productTokens`; full-phrase matching is unchanged.

Tests (`lib/ai/product-matching.test.ts`):

- `productTokens("Custom CRM and ERP")` = `["custom","crm","erp"]`.
- A furniture notice containing "and" gets **zero** product points and no "and" match.
- An "ERP implementation" notice still matches `erp` and scores above zero.

## 2. Required distinctions - current behaviour

| Distinction | Current handling | Status |
|---|---|---|
| Buyer industry vs procurement category | Buyer industry comes from the source's buyer/industry field; the feed's sector ("IT & Telecom") is not used as buyer industry | Correct in the evidence path |
| Buyer location vs service delivery location | Buyer location is matched against profile locations; `Search.remote` (international/both scopes) skips the location reject while keeping location as a score signal | Implemented with tests; delivery-location field optional next |
| Employment vacancy vs contract opportunity | Negative keywords (`job vacancy`, `internship`) and explicit-demand language; a vacancy is never converted into a requirement | Partial - depends on the ICP's negatives |
| Explicit purchasing requirement vs inferred prospect | `explicit_*` classifications vs `inferred` / `insufficient_evidence`, displayed separately | Implemented |
| Active procurement notice vs historical contract award | Withdrawn/cancelled language is detected; historical award notices are not distinguished | **Gap** |

## 3. Are genuine procurement notices rejected as "no explicit requirement"?

On the live FreeTender payload, all 50 entries were rejected with `no explicit requirement`. Their titles are purchase lists ("Entry and Mid Level Desktop Computer") and the descriptions only contain buyer, country, sector and closing date. The current demand lexicon does not treat "Supply of ..." or "Purchase of ..." as demand, so an ordinary tender title can indeed be classified as lacking explicit demand.

This **did not** change the ERP outcome: none of the entries mentions ERP/CRM or custom software, so they are rejected for product mismatch anyway. The demand lexicon now also recognizes `supply of` and `purchase of` as procurement demand (with regression tests), so an ordinary tender title is no longer classified as "no explicit requirement"; the remaining gap is active-notice vs contract-award classification.

## 4. Qualification thresholds

No threshold was lowered and no lead was fabricated. The approved ICP's 60/100 threshold remains.

## 5. Validation

- Type check passed.
- 412 unit tests passed (1 opt-in Ollama test skipped), including the new matching tests.
- 13 TiDB integration tests passed.
- Production build 58/58 pages.
- Browser acceptance: Smart Discovery 12/12, Evidence Auto-Fill 21/21.

## 6. Recommended next fixes

1. Model buyer location and delivery location separately; let remote delivery relax the location reject.
2. Recognize tender procurement verbs ("supply/purchase/procurement of") as demand, with regression tests.
3. Distinguish active notices from contract-award notices.
4. Use the ICP's excluded industries and the buyer's sector only as classification context, never as invented buyer industry.
