# Intelligent Evidence Auto-Fill — Implementation Report

Date: 2026-12-14
Status: Implemented and validated locally; deployment follows the acceptance run.
Scope: Advanced Discovery requirements Phases 1–9 (evidence auto-fill, approved-ICP population, qualification preview, document/URL/feed import, local Ollama extraction, security validation and documentation).

## 1. Objective

Reduce manual data entry when a reviewer records a buyer requirement while keeping every fact traceable to its source. The feature proposes values; a human still authorizes the source, reviews the evidence and approves or rejects it.

The implementation is additive. It preserves the existing deterministic extraction engine, the existing Evidence APIs and form, tenant scoping, RBAC, ICP module permissions, subscription enforcement, AI quotas and the approval gate.

## 2. Trust model

1. Deterministic labelled-text extraction is the baseline and always wins.
2. Local AI may only add a value when it supplies an excerpt that appears verbatim in the source. Ungrounded model values are discarded and reported.
3. A model can never invent an organization, deadline, budget, location or demand signal without a grounded excerpt.
4. Ambiguous dates (for example `05/06/2026`) are returned as `null`; the reviewer must choose.
5. Conflicting values require a manual selection; the extractor does not silently pick one.
6. Imported text is untrusted data. It is fenced inside `<SOURCE>` tags and the prompt explicitly forbids following instructions found in it.
7. Source authorization and evidence approval are never set by extraction. Both remain explicit human actions.
8. Manual values already in the form are preserved unless the reviewer ticks "Replace values I already entered".

## 3. What shipped

| Phase | Capability | Implementation |
|---|---|---|
| 1 | Browser-verifiable auto-fill panel | `EvidenceAutoFill` above the Evidence form: paste, document, authorized URL and requirement-feed modes; loading, error, stale-result invalidation, excerpts and field classifications. |
| 2 | Approved-ICP auto-population | `applyIcpsToSearch` merges approved ICP configuration into empty search fields only: buyer industry, location, keywords, products, exclusions. The ICP id and version are recorded on the run. Draft/unapproved profiles are not applied. |
| 3 | Qualification preview | `evaluateEvidence` returns score, weighted breakdown, classification, reasons, missing information and duplicate diagnostics. The UI shows why a record qualifies or was rejected before acceptance. |
| 4 | Document import | TXT, PDF and DOCX parsing with a 5 MB upload cap. DOCX uses a dependency-free ZIP reader with `zlib`; PDF reads embedded text operators only. Scanned/image-only PDFs are reported honestly; OCR is not available. |
| 5 | Authorized URL import | HTTPS only, explicit authorization checkbox, DNS/private-IP blocking, redirect re-validation, 12-second timeout and 2 MB response cap. No login, CAPTCHA or paywall bypass. |
| 6 | Local Ollama extraction | Optional structured pass through `requestWorkerCompletion` (`purpose: "generation"`), strict JSON schema, temperature 0, 6,000-character source truncation and grounding checks. Worker failure falls back transparently to deterministic extraction. |
| 7 | Authorized requirement discovery | Approved-ICP query planning plus an explicit RSS 2.0 / Atom / JSON Feed reader. Feed entries are listed for review; selecting one fills the review text and runs extraction. Nothing is fetched from entry links, saved or approved automatically. |
| 8 | Security and regression validation | Tenant-guarded routes, module/permission checks, per-tenant and per-user rate limits, SSRF tests, cross-tenant ICP rejection, unauthenticated API rejection, 390 unit tests, 13 integration tests and a 21-step browser acceptance run. |
| 9 | Documentation | This report, the acceptance report, the requirement-discovery report, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md` and the owner action list. |

## 4. Data flow

```
Paste text ─┐
TXT/PDF/DOCX├─> document/extract pipeline ─> deterministic extractor ─┐
HTTPS URL ──┤                                      │                  ├─> merge ─> review UI ─> Evidence form
RSS/Atom/JSON feed entry ─┘                        └─> optional local AI┘        (grounded only)
                                                                                       │
                                                                                       v
                                                                          manual source authorization
                                                                                       │
                                                                                       v
                                                                          Add reviewed evidence
                                                                                       │
                                                                                       v
                                                                    Evidence Search + qualification reasons
                                                                                       │
                                                                                       v
                                                                          manual Accept into CRM
```

Key modules:

- `lib/ai/evidence-extract.ts` — deterministic fields, date handling, conflict detection, warnings, excerpts.
- `lib/ai/evidence-service.ts` — shared paste/document/URL pipeline and engine metadata.
- `lib/ai/evidence-ai.ts` — local model prompt, schema, grounding, deterministic-wins merge.
- `lib/ai/document-text.ts` — dependency-free TXT/DOCX/PDF text extraction.
- `lib/ai/safe-url.ts` — SSRF-safe authorized retrieval and raw-response retention for feeds.
- `lib/ai/requirement-feed.ts` — RSS/Atom/JSON Feed parser with HTML/script stripping and HTTPS-only links.
- `lib/ai/discovery-strategy.ts` — search planning, evidence evaluation, reasons and missing-information output.
- `lib/ai/evidence-search.ts` — evidence search and duplicate diagnostics.
- `app/api/v1/research/evidence/{extract,document,url,feed}/route.ts` — guarded APIs.
- `components/discovery-workbench.tsx` — auto-fill panel, ICP preview, qualification display and apply behavior.
- `middleware.ts` — unauthenticated API requests now receive the intended JSON `401` instead of an HTML sign-in redirect that surfaced as `405`.

## 5. Security controls

- Authentication and tenant context are required before any extraction route runs.
- `authorizeTenant` enforces the research module and `leads:read` permission.
- ICP ids are validated against the active tenant; a cross-tenant id is rejected (browser-verified).
- Shared rate limits per tenant and per user: paste 30/min, document 12/min, URL 6/min, feed 6/min.
- URL and feed retrieval accept HTTPS only; credentials, IP literals and local/private hostnames are rejected; every DNS answer is checked; up to three redirects are re-validated; response size and time are capped.
- Feed parsing strips HTML/scripts, caps entries at 50, skips insecure or duplicate links and never follows entry URLs.
- Prompt injection is treated as data; model output is schema-validated and every non-null fact needs a verbatim excerpt.
- No paid provider is called. Local Ollama is used only when the reviewer enables it; the worker remains private to the owner's machine.
- No production data was modified, no ICP was approved, no campaign was activated and no external communication was sent during validation.

## 6. Classification and scoring

`evaluateEvidence` classifies a record as one of:

- `explicit_active` — explicit demand with a closing date;
- `explicit_unknown` — explicit demand without a closing date;
- `expired` — closing date is before today;
- `withdrawn` — cancellation language overrides the original demand;
- `insufficient_evidence` — demand language exists but the source type cannot establish confirmed demand;
- `inferred` — a potential prospect without confirmed buyer intent.

Scores are fit scores, not purchase probabilities. In the acceptance fixture, Northstar Precision Works scored `85/100` with `explicit_active`, matched product "ERP Suite", matched industry and location, an active closing date and explicit buyer demand.

## 7. Known limitations

- No OCR. Image-only/scanned PDFs return a warning and require manual entry.
- Only PDF text operators are read; complex or encrypted PDFs may produce no text.
- Ambiguous dates are intentionally left blank for a human decision.
- Feed reading is pull-only and explicit. There is no autonomous crawler, no portal login and no CAPTCHA/paywall bypass.
- A genuine third-party feed was not available during validation; the feed path was exercised with an isolated fixture and SSRF-negative tests. Live feed verification requires an owner-authorized URL.
- Authenticated production verification still needs an owner browser session; local acceptance used a fresh scratch TiDB database and fictional tenants.
- Local Ollama was verified with `qwen2.5:3b`; production use still depends on the owner's worker being online.

## 8. Validation summary

| Check | Result |
|---|---|
| Type check | Passed (`tsc --noEmit`) |
| Unit suite | 390 passed, 1 skipped (45 files; the skipped test is the opt-in live Ollama check) |
| Opt-in live Ollama test | Passed with `qwen2.5:3b`; accepted grounded organization/location/deadline/budget/currency, rejected ungrounded channel |
| Isolated TiDB integration tests | 13 passed across 2 files |
| Production build | Compiled successfully; 58/58 static pages generated |
| Browser acceptance | 21/21 steps passed on a clean scratch database |
| Unauthenticated extraction | `401` JSON `UNAUTHENTICATED` after the middleware fix |

Detailed browser evidence, screenshots and the exact acceptance sequence are in `docs/EVIDENCE_AUTO_FILL_ACCEPTANCE_REPORT.md`; automated requirement-discovery policy and limitations are in `docs/AUTOMATED_REQUIREMENT_DISCOVERY_REPORT.md`.

## 9. Deployment and rollback

- No database migration is required.
- The release is additive and can be rolled back to the previous Vercel deployment without data repair.
- Rollback affects only code paths introduced here; existing evidence records and CRM leads are untouched.

## 10. Owner actions

1. Provide one or more authorized RSS/Atom/JSON requirement feeds, or written permission for a specific source, including commercial-use and retention terms.
2. Approve the six Medhavya ICP drafts before they can drive searches.
3. Provide an owner browser session for authenticated production verification.
4. Keep paid AI inference disabled if the zero-spend policy remains in force; local Ollama remains the only AI path used here.
