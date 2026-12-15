# Overture Job API Acceptance Report

Date: 2026-12-15
Baseline: commit `81e06e7` (Task 1 - local-worker `overture.places` handler)
Status: Implemented, API-level acceptance passed 24/24 on an isolated TiDB test tenant, pushed; **not deployed**

## 1. What was built

New tenant-authorized asynchronous API surface over the **existing**
`AutomationJob` queue and the Task 1 local worker. No new queue, no new
tables, no migration.

### Endpoints

| Endpoint | Method | Permission | Purpose |
|---|---|---|---|
| `/api/v1/research/overture-jobs` | `POST` | `research` module + `leads:write` (+ active subscription) | Enqueue `overture.places`, returns **HTTP 202** immediately |
| `/api/v1/research/overture-jobs` | `GET` | `research` module + `leads:read` | Recent jobs for the caller's tenant |
| `/api/v1/research/overture-jobs/[id]` | `GET` | `research` module + `leads:read` | Status + tenant-scoped `ResearchRun` results |
| `/api/v1/research/overture-jobs/[id]` | `PATCH` `{action:"cancel"}` | `research` module + `leads:write` (+ active subscription) | Cancel pending/running job |

Smart Discovery UI is intentionally unchanged (out of scope).

### Enqueue validation (`lib/overture-jobs.ts`, strict Zod schema)

- Tenant identity comes only from the authenticated server-side context
  (`getAuthContext` → `ctx.tenantId`). A client-supplied `tenantId` or any
  unknown field is rejected (400).
- Platform workspace is rejected; module entitlement, RBAC permission and
  subscription lifecycle are enforced by the existing `authorizeTenant`.
- bbox: ordered, within world bounds, span <= 2 degrees.
- country: two-letter ISO (normalized to uppercase); locality <= 100 chars.
- categories: <= 10 safe lowercase labels (same rule as the Python connector).
- maxResults 1-20 (default 20); timeoutMs 5000-120000 (default 90000);
  release `YYYY-MM-DD.N` (default `2026-11-18.0`).
- `authorized: true` is required (explicit open-data authorization, mirroring
  the saved-feed pattern), and the connector must be `verified` in the
  runtime source registry, otherwise the API returns 503.
- ICP ids, when supplied, must be **approved profiles of this tenant**
  (403 `ICP_NOT_APPROVED` otherwise) and require the `icps` module.
- Rate limit: 10 submissions/min per tenant and per user (429).

### Reliability

- **Idempotency:** `Idempotency-Key` header (or body key). Same key + same
  parameters returns the existing job with `duplicate: true`; same key +
  different parameters returns 409. Without a key, an identical logical
  request (SHA-256 fingerprint of bbox/country/locality/categories/
  maxResults/release/icpIds) that is still pending/running returns the
  existing job instead of duplicating work.
- **Atomicity/quota:** duplicate check, quota reservation and insert run
  inside the existing per-tenant capacity lock. The plan `dataSourceDaily`
  limit (when set) caps Overture jobs per tenant per UTC day; cancelled jobs
  release their slot.
- **Bounded retries:** `maxAttempts = 2`; the local worker requeues once
  (15 s), then fails terminally.
- **Expiry:** jobs carry `expiresAt` = creation + 30 minutes. A pending job
  past expiry is reported as `expired`, is transitioned to cancelled with
  "Job expired before execution", and the local worker refuses to run it.
- **Cancellation:** pending jobs cancel immediately. Running jobs are
  cancelled cooperatively - the worker polls the job row every second while
  DuckDB runs, kills the Python process, renews the lease/heartbeat during
  execution, and its completion/failure updates are conditional on
  still-`running`, so a cancellation is never overwritten. Terminal jobs
  return 409.
- **Offline worker:** jobs queue normally while the local worker is offline
  (202 + `worker.online: false`) and execute when it next drains, subject to
  the 30-minute expiry. Status never fabricates progress percentages.
- **Cloud exclusion:** `lib/jobs/worker.ts` excludes `overture.places` from
  the cloud drain (shared `OVERTURE_PLACES_JOB` constant); only the owner's
  local worker executes it. Nothing exposes the worker or Ollama inbound.
- **Safe errors:** worker errors are sanitized (key-like material redacted,
  truncated to 400 chars); validation errors list the offending fields.

### Status/results response

`GET .../[id]` returns jobId, effective + stored status, created/started/
completed timestamps, attempts/maxAttempts, result count, `researchRunId`,
sanitized error, expiry, `worker {online, status, lastHeartbeatAt}`, the
normalized request, connector metadata (free, local-worker execution, dataset
release, attribution) and - when completed - the full `ResearchRun`
(meta, attribution and records with per-record provenance).

### Source registry

`overture_places` is registered in `lib/discovery-source-registry.ts`:
open-data access via local worker (`local_worker_open_data`), all countries,
free, authorization none, attribution "Overture Maps Foundation - Places
(open data; upstream providers Meta, Microsoft; CDLA-Permissive-2.0)",
limitations state the connector is verified live (release 2026-11-18.0) and
that records are inferred prospects, never confirmed buying intent.
`/api/v1/research/source-registry` now also layers this tenant's last
Overture retrieval and actual `workerOnline` state - connector availability
(`verified`) stays separate from worker online status.

## 2. API-level acceptance (isolated TiDB tenant `ui-test-co`, real worker)

Jobs were created **only through the authenticated API** (NextAuth credentials
session against the production build on scratch database
`ai_lead_gen_ui_test`); the real `scripts/worker-local.js` loop executed them.
24/24 checks passed:

| # | Check | Result |
|---|---|---|
| 1 | Unauthenticated POST rejected | 401 |
| 2 | Authenticated session (API tenant only) | PASS |
| 3 | Client-supplied `tenantId` rejected | 400 |
| 4 | POST returns 202 immediately (2.2 s, query takes ~90 s) | PASS |
| 5 | Queued with no worker process running; `worker.online=false` | PASS |
| 6 | Idempotent duplicate returns same job id, `duplicate:true` | PASS |
| 7 | Cross-tenant GET job | 404 |
| 8 | Cross-tenant PATCH cancel | 404 |
| 9 | Registry: `overture_places` verified, free, attribution present | PASS |
| 10 | Runtime distinguishes workerOnline (false offline / true running) | PASS |
| 11 | Job A `c5a45387-4543-4d2c-9bd2-547a6a4ed403` completed, attempts 1 | PASS |
| 12 | 10 real Noida records via status API | PASS |
| 13 | Provenance meta / CDLA-Permissive-2.0 / provider meta; no emails/phones | PASS |
| 14 | ResearchRun `c1777f69-f000-4b28-afb1-16b07fcbba2b`, release 2026-11-18.0 | PASS |
| 15 | Job B `730e86e0-49fd-4202-8a59-29c0552a8d66` cancel accepted (was running) | PASS |
| 16 | Job B remains `cancelled` afterwards (worker preserves it) | PASS |
| 17 | Ollama test queued via existing API (`qwen2.5:3b`) | PASS |
| 18 | Ollama inference completed on same worker loop (`connected`) | PASS |
| 19 | Job C `e712bf5a-e228-42cf-af93-7faae7b3665e` (5 s timeout) created 202 | PASS |
| 20 | Job C terminally `failed`, attempts 2, "query timed out after 5000ms" | PASS |
| 21 | Registry workerOnline=true + lastRetrieval while running | PASS |
| 22 | Registry workerOnline=false after worker stopped (connector still verified) | PASS |
| 23 | Full unit suite | 449 passed |
| 24 | TiDB integration suite | 13 passed |

Notes: the isolated scratch database had no seeded Ollama provider row, so
the acceptance seeded that one row in the scratch DB only (production already
has it) to exercise the unchanged inference path. No production data was
touched, no paid API was called (additional spend: INR 0).

## 3. Validation

- `npm run type-check`: passed.
- `npm test`: **449 passed** (441 baseline preserved + 8 new in
  `lib/overture-jobs.test.ts`), 1 opt-in Ollama test skipped (covered live by
  check 18 instead).
- `npx vitest run --config vitest.integration.config.ts`: **13 passed**.
- `npm run build`: 58/58 pages; both new routes compiled as dynamic.
- `node --check scripts/worker-local.js`: passed.

## 4. Usage

```bash
# Enqueue (returns 202 + jobId immediately; tenant from the session)
curl -b cookies.txt -X POST https://<app>/api/v1/research/overture-jobs \
  -H 'content-type: application/json' -H 'Idempotency-Key: my-key-20261215-1' \
  -d '{"bbox":{"minLon":77.28,"minLat":28.5,"maxLon":77.5,"maxLat":28.66},
       "country":"IN","locality":"Noida","categories":[],"maxResults":10,
       "release":"2026-11-18.0","timeoutMs":90000,"authorized":true}'

# Poll status/results
curl -b cookies.txt https://<app>/api/v1/research/overture-jobs/<jobId>

# Cancel
curl -b cookies.txt -X PATCH https://<app>/api/v1/research/overture-jobs/<jobId> \
  -H 'content-type: application/json' -d '{"action":"cancel"}'
```

## 5. Limitations / next

- Smart Discovery UI dispatch is the next approved milestone (not this task).
- Each query still scans the Places parquet on the local worker (~65-90 s);
  results are not cached.
- Jobs expire 30 minutes after enqueue if no local worker drains them.
- Not deployed: production release awaits owner approval.
