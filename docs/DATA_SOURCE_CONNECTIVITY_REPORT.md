# Data Source Connectivity Report

> Update 2026-12-13: the connection-status vocabulary, Test Connection buttons and usage metering
> described here were generalized to AI providers as well. See
> `docs/INTEGRATION_CONNECTIVITY_IMPLEMENTATION_REPORT.md`,
> `docs/INTEGRATION_TEST_REPORT.md` and `docs/OWNER_ACTION_REQUIRED.md`.

Date: 2026-12-13. Environment: local app + the production TiDB database (credentials read from
encrypted storage in-process). No API keys were printed, no billable request was made, and no
deployment was performed.

## Summary

| Provider | Credential | Actual connection | HTTP | Evidence |
|---|---|---|---|---|
| Google Places (Maps) | Saved (platform, `****fWVw`, enabled, v1) | **PERMISSION_DENIED** | 403 | `PERMISSION_DENIED: Permission denied on the service. (ACCESS_DENIED)` |
| PageSpeed Insights | Saved (platform, `****jK_U`, enabled, v1) | **CONNECTED** | 200 | Live run on example.com returned a Lighthouse score |
| Apollo.io | Saved (platform, `****TjWg`, enabled, v1) | **CONNECTED** | 200 | `GET /v1/auth/health` → `is_logged_in=true` |
| Hunter.io | Saved (platform, `****f558`, enabled, v1) | **CONNECTED** | 200 | Account endpoint: plan Free, 50 credits available, 100 verifications remaining |
| YouTube Data API | Saved (platform, `****fWVw`, enabled, v1) | **CONNECTED** | 200 | `i18nRegions` returned data |
| BuiltWith, X, Reddit, TikTok, phone verifier | Not configured | NOT_CONFIGURED | — | No stored key |
| Email verifier | Not configured (falls back to Hunter) | Uses Hunter above | — | Resolution order in `lib/ai/email-verifier.ts` |

Every API key that is stored is encrypted at rest (AES-256-GCM, `lib/encryption.ts`) and returned
to clients only as `****last4`. Four of the five stored providers are genuinely reachable; Google
Places is not.

## Google Places 403 — investigation

**Verified findings**

- The endpoint in use is the Places API (New): `POST https://places.googleapis.com/v1/places:searchText`.
- The response is HTTP 403 with `error.status = PERMISSION_DENIED`, `error.message = "Permission denied on the service."`
  and `error.details[0].reason = ACCESS_DENIED`.
- The exact same stored key is also configured for YouTube, and the YouTube Data API accepts it
  (HTTP 200). The key therefore exists, is not revoked, and is not globally invalid.
- The probe sent an empty `textQuery`; Google rejected it before any search, so no Places SKU was
  billed.

**Possible causes (cannot be checked from this environment)**

1. Places API (New) is not enabled for the Google Cloud project (most likely).
2. The key's API restrictions do not include Places API (New) (the older "Places API" is a different service).
3. Billing is not enabled, or the project is suspended.
4. A project/organization policy blocks the service.

**Owner action:** in Google Cloud Console open APIs & Services → Library, enable **Places API
(New)**, add it to the key's API restrictions, confirm billing, then use Super Admin → Data Sources
→ Google Places → **Test**. The report distinguishes this verified 403 from those possible causes;
none of them is assumed.

## Non-chargeable tests performed

- Google Places (New): empty text query. A 400 would prove the key works without a billable search; a 403 reports the rejection reason. Rejected with 403 → no charge.
- PageSpeed Insights: free `runPagespeed` on example.com.
- Apollo: free auth-health endpoint only. No people/company search (which consumes credits) was called.
- Hunter: free account endpoint only (returns plan and credits).
- YouTube: free `i18nRegions` list.

## Quotas and pricing constraints

- **Google Places (New):** pay-as-you-go with a recurring free usage credit per SKU (see current Google Maps Platform pricing). Text Search is a billable SKU once it succeeds; no charge occurred here.
- **PageSpeed Insights:** free; Google applies per-project daily quotas.
- **Apollo.io:** credit-based plans. The health endpoint is free; people/match and search consume credits, so no such call was made.
- **Hunter.io:** live account reports Free plan with 50 credits and 100 verifications remaining; a finder search costs 1 credit and a verification 0.5 (per the provider payload). Enrichment must stay budget-aware.
- **YouTube Data API:** free but quota-unit limited per project.

## Status reporting (Task 3) — implemented

A saved key is no longer displayed as "Connected". The new statuses are `NOT_CONFIGURED`,
`CONFIGURED`, `CONNECTED`, `UNAUTHORIZED`, `PERMISSION_DENIED`, `QUOTA_EXCEEDED`,
`BILLING_REQUIRED`, `CONNECTION_FAILED` and `DISABLED`, rendered on both the Super Admin matrix
and the company Integrations cards with:

- a **Test** button per provider (Super Admin: any scope; company: its effective key),
- last test time, last success time, sanitized provider message, HTTP status, latency,
- quota (plan/credits/verifications) when the provider returns it,
- a recommended resolution.

Results are stored on the credential row that was tested (`lastTestStatus`, `lastTestAt`,
`lastSuccessAt`, `lastTestResult`) and every test is audited (`data_source_tested`) without
secrets. The probe functions never perform billable requests and sanitize provider messages
before storage.

## Multi-tenant usage controls (Task 4)

| Requirement | Status |
|---|---|
| Global keys managed by Super Admin | Yes — admin data-source routes use `requireSuperAdmin` |
| Company key overrides global only for that company | Yes — `resolveDataSource`: company → global → env; a disabled company row does not fall back |
| Company usage restricted by subscription entitlements | Yes — module/permission guard, plan capacity (`maxLeads`, `maxUsers`, `maxCampaigns`, `maxDocuments`, `maxWorkspaces`), AI budgets |
| Global and company usage limits enforced | Added: per-company daily provider-call cap from the plan (`dataSourceDaily`, default 1000) plus a platform-wide cap (`DATA_SOURCE_GLOBAL_DAILY_CAP`, default 10000) |
| Consumption attributed to the right company | Yes — `DataSourceUsage(tenantId, providerKey, day)` counters; the global counter is separate (`tenantId = "platform"`) |
| Credentials never exposed to other tenants | Yes — encrypted at rest, masked in APIs, platform matrix is super-admin only |
| Concurrent requests cannot bypass limits | Yes — atomic unique-key upsert increments; over-cap requests are blocked |
| Execution stops when budgets are exhausted | Yes for AI (AI budget check) and provider calls (usage cap, fail-closed if metering errors); expired subscriptions block AI/writes via the API guard |

Metering is wired into the provider call sites in `lib/ai/discovery.ts` (Places, PageSpeed,
BuiltWith, Apollo, Hunter, X, YouTube, Reddit), `lib/social/signals.ts` (YouTube, X, Reddit,
Instagram, TikTok) and `lib/ai/email-verifier.ts` (Hunter). The phone-verifier placeholder is not
metered because it performs no provider call.

## Genuine lead discovery dry run (Task 5)

Workspace: Medhavya (`https-medhavya-com`). It has no company-level data-source override, so the
global keys above apply.

| Step | Result |
|---|---|
| 1. Business discovery | **BLOCKED** — Google Places returned 403 ACCESS_DENIED. No companies were created and no mock data was generated. |
| 2. Official website verification | Not executed — there is no genuine prospect to verify. |
| 3. Website performance analysis | Not executed (PageSpeed itself is verified connected). |
| 4. Contact enrichment | Not executed (Apollo/Hunter are verified connected). |
| 5. Email verification | Not executed. |
| 6. AI qualification | Not executed. |
| 7. Medhavya product matching | Not executed. |
| 8. Personalized email draft | Not executed; no outreach was sent. |

Running steps 2–8 against invented companies would violate the "do not invent companies,
contacts or business requirements" requirement, so the run stopped at the failed provider and the
error is reported as-is. Production discovery has no synthetic fallback unless demo mode is
explicitly double-enabled, which it is not.

**Resume procedure once Places is enabled:** in the Medhavya workspace run Research with a
5-result cap and a real target market, review the unverified leads, run qualification and offer
matching, then generate drafts (they stay in human approval; nothing is sent). Verified email
addresses are contact data, not marketing consent.

## Remaining blockers and owner actions

1. Enable **Places API (New)**, allow it on the key, and confirm billing in Google Cloud (blocks genuine discovery).
2. Configure a real sending mailbox and an approved test recipient before any outbound verification.
3. Confirm Hunter/Apollo plan budgets before large enrichment runs (Hunter Free has 50 credits).
4. Deploy the changes in this task when ready (not deployed automatically). Migration `20261213170000_data_source_health` is applied (additive).
5. Legal basis/consent review before cold outreach.

## Verification

- `npm run type-check` passed.
- `npm test` passed: 21 files / 183 tests (new: 10 connectivity-classification tests, 3 usage-cap tests).
- `npm run build` passed (`/api/v1/data-sources/[key]/test`, `/api/v1/admin/data-sources/[key]/test` emitted).
- Migration `20261213170000_data_source_health` applied to TiDB; a rolled-back runtime probe verified atomic usage increments and the new credential columns.
