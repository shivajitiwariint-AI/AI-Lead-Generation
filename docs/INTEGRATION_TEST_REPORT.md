# Integration Test Report

Date: 2026-12-13. Live probes used the stored credentials read server-side; no key was printed.
Automated tests use mocked provider responses and are clearly separated from live checks.

## Live connectivity (non-billable probes only)

| Provider | Credential | Result | Detail |
|---|---|---|---|
| Apollo.io | Global key saved | **CONNECTED** | `GET /v1/auth/health` 200 (`is_logged_in=true`) |
| Hunter.io | Global key saved | **CONNECTED** | Account 200: Free plan, 50 credits, 100 verifications |
| PageSpeed Insights | Global key saved | **CONNECTED** | `runPagespeed` 200 on example.com |
| YouTube Data API | Global key saved | **CONNECTED** | `i18nRegions` 200 (same key as Places) |
| Google Places (New) | Global key saved | **PERMISSION_DENIED** | 403 `ACCESS_DENIED`, "Permission denied on the service." |
| BuiltWith, X, Reddit, TikTok, phone verifier | Not configured | **NOT_CONFIGURED** | No stored key |
| AI providers (OpenAI, Gemini, Groq, Anthropic, Ollama) | Environment keys exist in production | **CONFIGURED / not tested live** | Inference is billable; INR 0 additional budget and no owner approval to spend, so no AI inference was executed |

### Google Places 403

Verified: the New Places endpoint is used; the response is `PERMISSION_DENIED` with reason
`ACCESS_DENIED`; the same key succeeds on YouTube, so the key is valid; the probe was an empty
query, so nothing was billed. Not verified (outside this environment): API enablement, key
restrictions, billing, project policy. See `docs/OWNER_ACTION_REQUIRED.md` for instructions.

## Automated tests (mocked, no network)

| Requirement | Test | Covered |
|---|---|---|
| Valid credentials | `lib/data-source-health.test.ts`, `lib/ai-test-classifier.test.ts` | Yes - 200 responses map to CONNECTED |
| Invalid credentials | same | Yes - 401 -> UNAUTHORIZED |
| Expired credentials | same | Yes - 401/403 paths (provider wording) |
| Missing credentials | `lib/data-source-health.test.ts` | Yes - NOT_CONFIGURED, no call |
| Global key inheritance | `lib/api-guard.test.ts`, `lib/data-sources` matrix code | Yes (existing) - company -> global -> env |
| Company-specific overrides | same | Yes (existing) |
| Disabled providers | classifier/status tests | Yes - DISABLED, never CONNECTED |
| HTTP 401 / 403 / 429 | `lib/integration-status.test.ts` | Yes - UNAUTHORIZED / PERMISSION_DENIED / RATE_LIMITED |
| Provider timeouts | classifier tests (`ETIMEDOUT`, `fetch failed`) | Yes - NETWORK_ERROR |
| Unavailable models | classifier tests (`404 ... does not exist`) | Yes - MODEL_UNAVAILABLE |
| Budget restrictions | `lib/ai-testing.ts` budget gate (code) + `lib/api-guard.test.ts` plan limits | Partially - the budget lookup itself needs a live DB; the gate is fail-closed |
| Unauthorized user access | `lib/api-guard.test.ts` route coverage + permission matrix | Yes |
| Cross-tenant access restrictions | `lib/api-guard.test.ts` | Yes |
| Secret protection | `lib/data-source-health.test.ts`, `lib/ai-test-classifier.test.ts`, `lib/logger.test.ts` | Yes - no key in any result or log |
| Accurate status updates | `lib/integration-status.test.ts` (health summary), classifier tests | Yes - configured is never verified |
| Places 403 mapping | `lib/data-source-health.test.ts` | Yes - PERMISSION_DENIED + resolution |
| Places 400 proves key without billing | `lib/data-source-health.test.ts` | Yes - CONNECTED, `billableCall=false` |

## Commands

- `npm run type-check` - passed.
- `npm test` - 23 files, **194 tests**, all passed.
- `npm run build` - passed.

## Not executed (and why)

- Live AI inference tests for OpenAI/Gemini/Groq/Anthropic/Ollama: potentially billable; no owner
  approval and INR 0 additional budget. The UI/API is ready for the owner to run them.
- Real Places business search: blocked by the 403 above; no mock data was generated.
