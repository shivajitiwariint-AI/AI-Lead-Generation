# Proposal Workflow Acceptance Report

Date: 2026-12-15
Scope: proposal preparation from reviewed opportunities
Status: Preparation module implemented and unit-tested; API/UI integration not yet implemented; nothing is submitted

## 1. What exists

`lib/ai/proposal.ts` (commit `f91826a`) prepares, deterministically:

- **Requirement summary** - buyer, location, closing date, budget, title, source summary and source URL, copied from the reviewed opportunity.
- **Relevant company capabilities** - only active catalogue products/services whose name, keywords or features appear in the requirement text, each with the catalogue description as evidence and the matched terms.
- **Suggested solution** - built from the matched catalogue entries; if nothing matches it explicitly says not to claim experience.
- **Estimated scope** - the matched entries' names and features (source-backed), capped.
- **Eligibility checklist** - split into source-stated eligibility, tenant-declared properties (clearly labelled "declared by your company, not verified") and not-established items (turnover, certifications, registration, past performance).
- **Questions for the buyer** - only for details actually missing (budget, closing date, eligibility, permitted channel) plus integration and evaluation questions.
- **Recommended next action** - uses the recorded permitted channel if present; otherwise says no channel is recorded.
- **Disclaimer** - no invented qualification; human approval is mandatory before any external communication, bid or submission.

## 2. What is not implemented

- The authorized API endpoint and the UI button in the reviewed-opportunity panel. The module is ready but is not exposed yet.
- Local-AI polishing of the proposal text. The current draft is deterministic and grounded; any AI pass must keep the same grounding rules.
- Submission, email sending, bid filing or marketplace proposals - intentionally out of scope.

## 3. Tests

`lib/ai/proposal.test.ts` (4 tests):

- only matching approved capabilities are used (ERP matched, CRM not claimed);
- source facts, declared facts and unestablished facts stay separate;
- no capability is invented when the catalogue does not match;
- missing opportunity details become questions and the next action states that no channel is recorded.

## 4. Safety properties

- No qualification, portfolio, pricing or eligibility is invented.
- Tenant-declared registration data is never presented as verified.
- No external communication or submission path exists.

## 5. Next milestone

Expose `POST /api/v1/research/proposal` for a reviewed run/evidence id, resolve the business context server-side, render the draft in the review panel with copy/download, and keep submission manual.
