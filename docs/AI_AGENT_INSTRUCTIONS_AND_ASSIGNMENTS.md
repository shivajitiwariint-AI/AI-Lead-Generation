# AI Agent Instructions and Assignments

Date: 2026-12-15
Scope: inventory of the actual runtime AI responsibilities, tenant model assignments and business-context delivery
Status: Audit complete; context resolver integrated into Smart Discovery planning; broader agent routing is the next milestone

## 1. Runtime inventory (verified in code)

Model assignments are tenant-scoped through `MODULE_KEYS` in `lib/ai/assignments.ts`:

`chatbot`, `lead_extraction`, `lead_qualification`, `company_research`, `complex_analysis`, `email_drafting`, `conversation_summary`, `embeddings`.

Assignments resolve company override → platform default. Embeddings accept only embedding-capable models with no fallback.

## 2. Requested agent responsibilities mapped to reality

| # | Requested agent | Actual implementation | Status |
|---|---|---|---|
| 1 | Company Intelligence | `company_research` module; website review (`reviewWebsite`) is deterministic and excerpt-based | Partial |
| 2 | Product Intelligence | Company catalogue + `loadOffers`; no dedicated AI module | Partial |
| 3 | Search Planning | Deterministic `planSearch` (no AI call) + ICP query engine | Implemented (deterministic) |
| 4 | Domestic Discovery | Research sources, feeds, evidence, first-party inbound | Partial |
| 5 | International Discovery | Same engine; no international source connector authorized | Missing connectors |
| 6 | Freelance Discovery | None | Missing |
| 7 | Contract Discovery | Evidence/RFP flows only | Partial |
| 8 | Government Tender Agent | Tender evidence types, authorized feeds (FreeTender verified) | Partial |
| 9 | Corporate Procurement Agent | Authorized URL/document/feed evidence | Partial |
| 10 | Website Audit Agent | Website review + PageSpeed integration (key-dependent) | Partial |
| 11 | Evidence Extraction Agent | `lead_extraction` + `lib/ai/evidence-ai.ts` (grounded local Ollama) | Implemented |
| 12 | Qualification Agent | `lead_qualification` + deterministic `evaluateEvidence` | Implemented |
| 13 | Duplicate Detection Agent | Deterministic company/URL dedupe | Implemented |
| 14 | Proposal Preparation Agent | None (only template notes on catalogue items) | Missing |
| 15 | Sales Follow-up Agent | `email_drafting`, `conversation_summary`, follow-up jobs | Implemented |

Missing agents were not created: deterministic logic covers most of the pipeline, and creating empty AI agents would not be honest progress.

## 3. Runtime instructions and business context

- Existing prompts live in `lib/ai/orchestrator.ts`, `research.ts`, `qualification.ts`, `email.ts`.
- Before this change: `research.ts` read `salesObjectives`, qualification/email read their own profile fields, orchestrator/real-estate/software-outreach read `targetMarket`. Smart Discovery did not read the company context at all.
- After this change: `lib/business-context.ts` resolves one tenant context. `POST/GET /api/v1/business-context` expose it, the company page previews it, and Smart Discovery search planning consumes `planningSignals` (query shaping only, never a hard filter).
- Routing the remaining agents through the resolver is queued; no agent prompt was changed in this release.
- Retrieved content remains untrusted data; existing prompts already forbid following embedded instructions.

## 4. Per-agent contract

No new agent was added, so no new contract was invented. The existing modules keep their present input/output contracts, tenant context, quotas and approval gates. A versioned contract (objective, schemas, tools, permissions, budget, stop/retry, evidence, approval) for the existing eight modules is a documentation milestone that requires owner review of model choices.

## 5. Owner actions

- Confirm model assignments for the eight existing modules in AI Assignments.
- Approve the remaining ICP drafts and the company context fields.
- Decide whether new agents (freelance, contract, proposal) should be created once permitted sources exist.
