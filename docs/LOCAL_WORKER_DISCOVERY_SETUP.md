# Local Worker Discovery Setup (Windows)

Date: 2026-12-16
Scope: one trusted worker process serving Ollama inference, Overture Places
queries and Lighthouse website analysis for one configured tenant workspace.
Additional paid API cost: **INR 0** (local electricity/bandwidth excluded).

## 1. Required software (one-time)

| Component | Requirement | Verify |
|---|---|---|
| Node.js | 20+ with repo dependencies (`npm install` in repo root; includes Lighthouse 13.8) | `node --version` |
| Python | 3.10+ with DuckDB | `python -m pip install duckdb` then `python -c "import duckdb"` |
| Chromium | Playwright Chromium is auto-discovered (`%LOCALAPPDATA%\ms-playwright\chromium-*`); otherwise install Chrome and set `CHROME_PATH` | `node scripts/lighthouse_probe.mjs --validate` (feed JSON on stdin) |
| Ollama | Running locally on `http://127.0.0.1:11434` with a chat model (e.g. `qwen2.5:3b`) and `nomic-embed-text` for embeddings | `ollama list` |

Never expose Ollama or the worker on a public inbound port. The worker only
makes **outbound** database connections to TiDB.

## 2. Configuration

Create `.worker.env` in the repo root (or set environment variables):

```
DATABASE_URL=<same TiDB connection string as the app>
WORKER_TENANT_SLUG=<workspace slug>     # or WORKER_TENANT_ID=<uuid>
WORKER_PYTHON=python                    # optional if python is on PATH
CHROME_PATH=<optional path to chrome.exe>
OLLAMA_BASE_URL=http://127.0.0.1:11434  # loopback only
```

Workspace ids/slugs can be listed safely with `node scripts/worker-local.js --list-tenants`.

## 3. Start / stop / verify

```powershell
# Start (foreground; Ctrl+C stops cleanly and marks the worker offline)
node scripts/worker-local.js

# One drain then exit (manual test)
node scripts/worker-local.js --once

# Status: heartbeat, installed models, recent runs
node scripts/worker-local.js --status
```

The application shows live worker status (online/offline, last heartbeat) in
the Ollama settings/worker status and the Overture status panel in Smart
Discovery. If the laptop is offline, cloud sources (TED, Contracts Finder,
Find a Tender, CanadaBuys, authorized feeds) keep working; local jobs queue
and expire after 30 minutes.

## 4. What the worker executes

- `ollama.sync_models` / `ollama.inference` - local model catalogue + inference
- `overture.places` - bounded DuckDB Places queries (max 20 records, bbox ≤ 2°)
- `website.lighthouse` - headless-Chrome Lighthouse observations (HTTPS public
  URLs only; DNS-proven public addresses; bounded time/memory)

Cloud workers cannot claim these job types. Tenancy is enforced by the
configured tenant filter on every claim.

## 5. Troubleshooting

| Symptom | Check |
|---|---|
| Jobs stay queued | Worker process stopped, wrong `WORKER_TENANT_SLUG`, or `.worker.env` missing `DATABASE_URL` |
| Overture job failed `DUCKDB_MISSING` | `python -m pip install duckdb` for the `WORKER_PYTHON` interpreter |
| Website job failed / probe exit | Chromium missing: install Playwright Chromium or set `CHROME_PATH`; run the probe `--validate` smoke test |
| Ollama offline in app | Ollama service stopped, or model not pulled (`ollama pull qwen2.5:3b`) |
| Worker online but jobs not claimed | Job tenant differs from worker tenant; check `--status` tenant line in logs |
