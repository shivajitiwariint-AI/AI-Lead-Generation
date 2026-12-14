# Integration Connectivity Implementation Report

Date: 2026-12-13. Scope: centralized Test Connection for data sources and AI providers, accurate
statuses, scope-aware credential resolution, usage metering, health summaries and Test All.

## What already existed (reused, not duplicated)

- **SMTP Test Connection** (`app/api/v1/smtp/route.ts` + `components/smtp-card.tsx`): the pattern
  for a real transport check, kept unchanged.
- **Data-source credentials** (`DataSourceCredential`, `lib/data-sources.ts`, `lib/encryption.ts`):
  encrypted at rest, `tenantId = "platform"` for global keys, a company row for overrides.
- **AI credentials** (`AICredential`, `lib/ai/credentials.ts`): same platform/company scope model,
  with `resolveProviderCredential` implementing company -> global -> environment precedence.
- **AI gateway** (`lib/ai-gateway.ts`): `testProviderConnection` / `testModelConnection` already make
  one minimal real `callProvider` inference (no mock engine), and the AI setup check
  (`/api/v1/admin/ai/test`) already tests primary and fallback assignments separately.

## What was added

### Shared status vocabulary (`lib/integration-status.ts`)

`NOT_CONFIGURED, CONFIGURED, NOT_TESTED, TESTING, CONNECTED, UNAUTHORIZED, PERMISSION_DENIED,
BILLING_REQUIRED, QUOTA_EXCEEDED, RATE_LIMITED, MODEL_UNAVAILABLE, NETWORK_ERROR,
CONNECTION_FAILED, DISABLED`.

`classifyHttpFailure` distinguishes auth (401), rate limits (429), quota, billing, disabled APIs,
permission denials, unavailable endpoints (404) and server/network failures. `isFailingStatus` and
`summarizeIntegrationHealth` are shared by the UI and tests.

### Data sources

- `lib/data-source-health.ts`: non-billable probes per provider (Places empty-query, Apollo
  auth-health, Hunter account, PageSpeed/YouTube free reads, X/Reddit/TikTok read-only calls).
  Providers without a safe probe report `CONFIGURED`, never `CONNECTED`.
- `lib/data-source-testing.ts` + `POST /api/v1/data-sources/[key]/test` (company) and
  `POST /api/v1/admin/data-sources/[key]/test` (Super Admin, any scope). Tests use the **effective**
  key (company override, inherited global or environment) and persist the sanitized result on the
  credential that was tested.
- Migration `20261213170000_data_source_health`: `lastTestStatus`, `lastTestAt`, `lastSuccessAt`,
  `lastTestResult` on `DataSourceCredential` and the `DataSourceUsage` counters.

### AI providers and models

- Migration `20261213180000_ai_test_results`: `AITestResult` keyed by
  `(tenantId, targetType, targetId)` so a platform test never overwrites a company test.
- `lib/ai-test-classifier.ts` (pure, tested): maps provider errors to the status vocabulary and
  sanitizes key-like strings.
- `lib/ai-testing.ts`: `runProviderTest`, `runModelTest`, `invalidateAiTests`, `listAiTestResults`.
  Tests check the provider/model enabled state, effective credential source, and the AI budget
  **before** calling; an exhausted budget returns `QUOTA_EXCEEDED` with `budgetBlocked` and makes no
  call. `CONNECTED` is only produced by a successful live response.
- Endpoints: provider test (`/api/v1/admin/ai/providers/[id]/test`, now scope-aware), model test
  (`/api/v1/admin/ai/models/[id]/test`, now scope-aware), and company test
  (`/api/v1/ai-credentials/test`). All are rate-limited (6/min).
- Invalidation: saving/toggling/removing a data-source or AI credential, toggling a provider or
  model, resets the stored results. A rotated key can never keep an old `CONNECTED`.

### UI

- `components/integration-status.tsx`: one badge/detail component for both domains (last test, last
  success, HTTP code, latency, sanitized error, quota, recommendation).
- `components/integration-health-summary.tsx`: total, configured, verified, failed, not tested,
  disabled and the last health check.
- Super Admin **Data Sources**: persisted status per provider, Test per card, **Test All Configured
  Integrations** (sequential, lists providers first, states that probes are non-billable).
- Super Admin **AI Providers**: credential-scope selector (global or a company), inherited-key
  source labels, persisted provider/model status, Test per provider, **Test All Configured
  Integrations** with an explicit cost warning and confirm step.
- **AI Credentials** (company admins): Test button using the effective key, persisted result.

## Security and cost controls

- Keys are decrypted only server-side; APIs return `****last4`/presence booleans. Probe messages are
  sanitized before storage or display.
- All test endpoints require authentication plus RBAC (`integrations:*`, `ai` module or Super
  Admin), are tenant-scoped, rate-limited, and use request timeouts.
- Provider URLs are fixed constants - no user-supplied endpoint is fetched (no SSRF).
- Data-source probes are non-billable. AI inference tests can consume credits, so the UI warns and
  requires confirmation, and the server enforces the AI budget first.
- Tests create no leads, send no email and activate no campaigns.

## Verification

- `npm run type-check` passed; `npm test` 23 files / 194 tests passed; `npm run build` passed.
- Migrations applied to TiDB (additive).
- See `docs/INTEGRATION_TEST_REPORT.md` for the test matrix and live results.
