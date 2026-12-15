# Direct Business Discovery Implementation Report

Date: 2026-12-15
Scope: direct business and website customer discovery
Status: Classification implemented and unit-tested; source expansion remains blocked by owner authorization / paid providers

## 1. Audit of existing connectors

| Connector | Actual state | Permitted for zero-cost discovery? |
|---|---|---|
| Authorized RSS/Atom/JSON feed | Verified (SSRF-safe, explicit authorization) | Yes |
| EU TED official API | Verified live (HTTP 200) | Yes |
| First-party inbound enquiries | Verified | Yes |
| CSV import / manual evidence | Verified | Yes |
| Website review (authorized excerpt) | Verified, deterministic | Yes |
| PageSpeed Insights | Code exists; needs a platform API key | Only with a configured key |
| Google Places (New) | Credential exists but API returned 403 until enabled/billed | No (paid / not enabled) |
| Apollo / Hunter | Credentials exist; paid plans and credits | No under the zero budget |

A successful connectivity test does not grant commercial storage, enrichment or outreach rights; each provider's terms still apply.

## 2. Implemented in this milestone

`lib/ai/opportunity-mode.ts` classifies reviewed results into the four business modes required for direct discovery:

- **A - Explicit buyer requirement** (`explicit_*` classification)
- **B - Potential business customer** (ICP match without purchasing intent)
- **C - Website improvement prospect** (website evidence; a technical problem is a signal, not buying intent)
- **D - International outsourcing opportunity** (remote delivery allowed and buyer outside the target location)

The Smart Discovery candidate card shows the mode next to the existing classification. It reuses the qualification output; no second engine was created.

Tests: `lib/ai/opportunity-mode.test.ts` (3 tests) - explicit vs inferred, website prospect, international outsourcing only when remote and outside the target.

## 3. Company context used

Direct discovery consumes the existing business context: description, products, services, properties, sales objectives, approved ICPs, target segments/markets, delivery models, keywords, intent and negative signals (`lib/business-context.ts`). ICPs are never auto-approved.

## 4. Not implemented / blocked

- No new direct-business source was authorized. Google Places is not enabled and Apollo/Hunter are paid.
- PageSpeed-driven website prospect scoring needs a configured key.
- No live private-sector opportunity was retrieved, so no customer opportunity is claimed.

## 5. Owner actions

1. Enable Google Places (New) with an approved budget, or provide an authorized business directory feed.
2. Confirm PageSpeed key availability.
3. Approve ICP drafts and fill Services/Properties/Sales Objectives.
