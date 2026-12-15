# Overture Worker Implementation Report

Date: 2026-12-15
Scope: `overture.places` job handler in the existing local worker
Status: Implemented, executed end-to-end against live Overture data, and pushed; not deployed

## 1. What was built

### Connector - `scripts/overture_places.py`

- Reads one JSON request from stdin, writes one JSON response to stdout.
- Validated inputs: bounding box (ordered, world bounds, at most 2 degrees span), optional two-letter country, optional locality, up to 10 safe category strings, `maxResults` 1-20, dataset release `YYYY-MM-DD.N`, timeout 5000-120000 ms.
- DuckDB limits: 2 threads, 1 GB memory, bounded `LIMIT`, S3 region set, `httpfs` only.
- Fully parameterized SQL (bbox, country, locality, categories); the release is regex-validated before it enters the path.
- Selects organization-level fields only: id, name, category, basic category, confidence, websites, country/locality/region, coordinates, source dataset/license/provider. **No emails or phone numbers are selected.**
- Returns structured errors (`INVALID_INPUT`, `BBOX_TOO_LARGE`, `DUCKDB_MISSING`, `QUERY_FAILED`, ...).
- Never downloads the worldwide dataset - only the bounded predicate scans the Places parquet.

### Worker - `scripts/worker-local.js`

- New supported job type `overture.places`; the existing Ollama sync/inference paths are untouched.
- `runOverture` validates the payload, spawns Python **without a shell** (fixed script path, request on stdin), caps stdout/stderr, enforces the per-job timeout by killing the process, watches for worker shutdown to cancel, and sanitizes every record (website must be http(s), strings truncated, no contact data).
- Results are written to an existing tenant-scoped `ResearchRun` (`discoveryType = "overture_places"`) with criteria containing the request, dataset release, provenance, attribution and job id - no schema migration.
- Job claiming, leases, heartbeats, retries and tenant isolation are the existing `AutomationJob` mechanics (`tenantId` filter).
- `lib/jobs/worker.ts` excludes `overture.places` from the cloud drain, so only the owner's local worker executes it; stale leases are still recovered.

## 2. Acceptance evidence (real execution)

| Check | Result |
|---|---|
| Job type | `overture.places` |
| Job id | `c26c46da-c3c2-4786-8f8e-9c1d189f35d6` |
| Job status | **completed**, attempts 1, no error |
| Worker | `scripts/worker-local.js --once` (tenant `ui-test-co`) |
| Result run | `e0579072-9a01-4c02-8f50-288667fb8e34` |
| Records | **10 real Noida business records** |
| Request | bbox 77.28-77.50 E / 28.50-28.66 N, country IN, locality Noida, release 2026-11-18.0, max 10, timeout 90 s |
| Provenance | dataset `meta`, license `CDLA-Permissive-2.0`, provider `meta` |
| Attribution | Overture Maps Foundation - Places |
| Query time | 65.7 s |
| Personal contact data | none (verified) |
| Timeout handling | job `753add23-32f8-412a-9dad-5ec081ca6d09` with 5 s timeout: **failed**, attempts 1, error "Overture query timed out after 5000ms" |
| Ollama jobs | code path unchanged; existing worker tests pass |

## 3. Tests and validation

- `lib/ai/overture-connector.test.ts` (3 tests): bounded request accepted; oversized limits/bbox, bad release, too many categories and excessive timeout rejected; connector source never selects emails/phones.
- `npm run type-check`: passed.
- `npm test`: **441 passed**, 1 opt-in Ollama test skipped.
- `npm run build`: 58/58 pages.

## 4. Owner setup (Windows PowerShell)

```powershell
# One-time: Python + DuckDB (free, no API key)
python --version
python -m pip install duckdb

# Worker configuration (.worker.env or environment)
$env:WORKER_TENANT_SLUG = "your-tenant-slug"   # or WORKER_TENANT_ID
$env:WORKER_PYTHON = "python"                   # optional if python is on PATH

# Run one drain (useful for a manual test) or keep it running
node scripts/worker-local.js --once
node scripts/worker-local.js

# Status / stop
node scripts/worker-local.js --status
# Ctrl+C in the running window (the worker writes .worker.pid)
```

No separate discovery script is needed: the worker claims `overture.places` jobs like any other job.

## 5. Limitations

- Query time is dominated by scanning the Places parquet (~66 s for the Noida box); results are not cached yet.
- Overture records are directory data: they are **inferred business prospects**, never confirmed buying intent.
- The Smart Discovery UI is intentionally not modified in this task; dispatching `overture.places` from the Find Customers workflow is the next approved milestone.
- No paid API, no deployment.

## 6. Security notes

- Tenant-bound: the worker only claims jobs of its configured tenant and writes the result run under `job.tenantId`.
- No public endpoint exposes the owner's machine or Ollama.
- Subprocess arguments are fixed; user data travels on stdin and is validated twice (Node and Python).
