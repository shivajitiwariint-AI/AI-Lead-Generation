# ICP search integration test report

Date: 2026-12-14 · All automated tests are mocked/isolated; no provider call was made.
Run: `npm test` → 35 files / **339 tests** passed. Type-check and production build passed.

## Test coverage added

| Requirement | Test | Evidence |
|---|---|---|
| Multiple ICP profiles / validation | `lib/icp.test.ts` | Valid profile accepted; empty, duplicate and target/excluded-conflict profiles rejected |
| Product-to-ICP associations | `lib/icp.test.ts` | `unknownIcpProducts` rejects products outside the tenant catalogue |
| Cross-tenant access rejection | `lib/icp-store.test.ts` | Foreign-tenant get/archive/update return null/false and never call update or list products |
| All ten industry categories | `lib/icp.test.ts` | Every `INDUSTRY_OPTIONS` entry generates queries containing its own label |
| Selling industry vs customer industry | `lib/icp.test.ts` | **Regression test:** seller `softwareit`, target `manufacturingb2b` → queries contain "manufacturing", never "Software & IT"; seller snapshot preserved |
| ICP-driven query generation | `lib/icp.test.ts` | Deterministic bounded plans, rationale per query, version recorded, dedupe, cap |
| Negative keyword filtering | `lib/icp.test.ts` | Queries containing a negative keyword are dropped |
| All query modes | `lib/icp.test.ts` | business, requirement, rfp, tender, supplier, distributor, product, customer |
| Research integration | `lib/icp.test.ts` + route integration | `applyIcpsToSearch` fills buyer/location/keywords/products and records `icpIds`/`icpVersions`; the discovery route loads only approved tenant ICPs and merges before campaign restrictions |
| Campaign integration | `lib/campaigns.test.ts` (normalizer) | `icpIds` normalized; `campaignSearch` merges campaign ICPs; product/location restrictions still enforced |
| Profile versioning | `lib/icp.test.ts` / store | Query plan carries the ICP version; a definition change bumps version and returns to draft |
| Qualification and rejection explanations | `lib/icp.test.ts` | Query rationale; existing `evaluateEvidence` reject reasons preserved |
| Existing product-level ICP compatibility | full suite | Offer catalogue and matching tests unchanged |
| Subscription enforcement | API guard + `authorizeTenant` | `settings:write` + `activeSubscription` for writes |
| Budget enforcement | `lib/ai-quota.test.ts`, `lib/ollama-bridge.test.ts` | Existing quota tests still pass |
| Concurrent quota reservation regression | `npm test` | Reservation tests pass after the ICP changes |

## Not tested (honest limits)

- The ICP migration was **not applied**, so no live database integration test of the ICP tables was
  run. The store tests use a mocked Prisma client.
- No live search was executed with an ICP (that would require the migration, an approved profile and
  an authorized provider search - potentially billable).
- No provider call, no customer communication, no production data change.

## Commands run

- `npm run type-check` - passed
- `npm test` - 339 passed
- `npm run build` - passed (`/icps`, `/api/v1/icps*` emitted)
