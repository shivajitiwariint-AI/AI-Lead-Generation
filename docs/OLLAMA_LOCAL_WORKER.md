# Ollama local worker

The Vercel app never connects to your localhost. A trusted worker on your Windows
machine connects **outbound** to TiDB, claims only your workspace's jobs, calls
Ollama at `http://127.0.0.1:11434`, and writes validated results back. Port 11434
is never exposed.

## What it does

- **Registration & heartbeat**: every few seconds the worker records its id,
  Ollama reachability, installed models and heartbeat in `LocalWorker`.
  Online = heartbeat within the last 90 seconds.
- **Model sync**: `GET /api/tags` is compared with the `AIModel` rows for Ollama.
  Installed models become `available` (and missing ones are registered);
  uninstalled models become `unavailable` with a reason. Nothing is deleted,
  so assignments and history survive. Inventory changes are detected on each
  heartbeat and synced automatically (no manual step needed).
- **Embeddings**: an installed embedding model (e.g. `nomic-embed-text:latest`)
  runs `POST /api/embed`; the worker validates that the vector is non-empty, all
  finite numbers, and stores the model, dimensions and vector. The Embeddings
  module accepts only embedding-capable models and has no fallback, so vectors
  from different models/dimensions never share an index.
- **Inference jobs**: the app queues `ollama.inference` jobs with a
  `LocalInferenceRun`; the worker runs `POST /api/chat` with the installed model
  and stores the response, error, latency and status
  (`connected`, `model_unavailable`, `network_error`, `failed`).
- **Tenant isolation**: the worker claims jobs only for its configured tenant and
  re-checks that the run belongs to the same tenant before writing.
- **Idempotency/retries**: jobs are claimed atomically (`pending -> running`,
  lease), finished runs are skipped, failures retry up to `maxAttempts`.
- **Usage limits**: the test API is rate-limited (6/min) and capped per tenant
  per day (`OLLAMA_RUNS_DAILY_CAP`, default 200). Ollama is local, so no paid
  API is consumed; no fallback to paid providers is ever made.
- **Async work**: `POST /api/v1/ollama/inference` queues `research`,
  `qualification`, `email_drafting` or `chat` for a lead (`leadId`) or a raw
  `prompt`. Prompts are built only from stored lead facts and the model is told
  never to invent missing details. Results land in `LocalInferenceRun` for
  review - they are never auto-applied and no email is sent. Embeddings run
  through the same pipeline when the selected model is embedding-capable
  (`POST /api/embed`, validated vector + dimensions).
- When the selected model belongs to Ollama, the gateway uses the same local
  queue and polls the matching tenant and run for up to 25 seconds. It preserves
  the existing mock fallback on failure or timeout. A late job can still finish.
  Other provider assignments are unchanged. No paid fallback is triggered.

## Super Admin workspace selection

Open **AI Providers → Ollama local worker**. The platform card lists registered
company workers. Click a company there or choose it under **Credential scope**.
The card names the selected workspace. Status, Start, Stop, Sync Models, Test
Inference and result polling follow that selection. Only Super Admin can select
a different company. Cross-company run history is limited to diagnostic tests.

An empty platform registration is expected when the worker belongs to a
company. A stopped process or an expired heartbeat hides stale availability.
If a fresh heartbeat reports that Ollama is unreachable, check the Ollama
service on that worker machine. Start and Stop require the local supervisor.
Avoid running a second worker when the supervisor already manages one.

After updating the worker script, restart the managed worker during a planned
maintenance window so it reads the new generation options and logging rules.
Keep the existing company assignment. No new API key or public port is needed.

## 1. Configure (once)

```powershell
cd "E:\Demo Website\AI Lead Generation"

# Find your workspace id/slug
node scripts\worker-local.js --list-tenants

# Create worker settings (git-ignored)
@"
WORKER_TENANT_SLUG=https-medhavya-com
OLLAMA_BASE_URL=http://127.0.0.1:11434
WORKER_INTERVAL_MS=5000
"@ | Set-Content -Path .worker.env -Encoding utf8
```

Use `WORKER_TENANT_ID=<uuid>` instead of the slug if you prefer. The worker also
reads `.env` (database URL, encryption key) - never share either file.

## 2. Start

Foreground (watch the logs):

```powershell
cd "E:\Demo Website\AI Lead Generation"
node scripts\worker-local.js
```

Background (hidden window):

```powershell
Start-Process -FilePath "node.exe" -ArgumentList "scripts\worker-local.js" `
  -WorkingDirectory "E:\Demo Website\AI Lead Generation" -WindowStyle Hidden
```

## 3. Verify

```powershell
cd "E:\Demo Website\AI Lead Generation"

# Ollama itself + installed models
Invoke-RestMethod http://127.0.0.1:11434/api/tags | ConvertTo-Json -Depth 5

# One real inference directly from Ollama
$body = '{"model":"qwen2.5:3b","messages":[{"role":"user","content":"Reply with exactly: OK"}],"stream":false,"options":{"num_predict":16,"temperature":0}}'
Invoke-RestMethod -Uri http://127.0.0.1:11434/api/chat -Method Post `
  -ContentType 'application/json' -Body $body -TimeoutSec 180

# Sync models + process queued jobs once
node scripts\worker-local.js --sync
node scripts\worker-local.js --once

# Worker, model availability and recent runs
node scripts\worker-local.js --status
```

In the app: **AI Providers -> Ollama local worker** shows worker online/offline,
last heartbeat, installed models, Sync Models and Test Inference (a real
`/api/chat` through the worker; it never reports success without a provider
response).

## 4. Stop

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'worker-local\.js' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

## 5. Windows Task Scheduler (auto-start)

The worker supervisor keeps the worker in sync with the Super Admin **Start/Stop** control
(AI Providers -> Ollama local worker). Register it once from an **elevated** PowerShell:

```powershell
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute $node `
  -Argument "scripts\worker-supervisor.js" `
  -WorkingDirectory "E:\Demo Website\AI Lead Generation"
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "AI Lead Generation Worker Supervisor" `
  -Action $action -Trigger $trigger -Settings $settings -RunLevel Highest `
  -Description "Keeps the local Ollama worker in sync with the Super Admin start/stop control."
Start-ScheduledTask -TaskName "AI Lead Generation Worker Supervisor"
```

Without elevation you can run the supervisor directly:

```powershell
Start-Process -FilePath "node.exe" -ArgumentList "scripts\worker-supervisor.js" `
  -WorkingDirectory "E:\Demo Website\AI Lead Generation" -WindowStyle Hidden
```

Check / remove:

```powershell
Get-ScheduledTask -TaskName "AI Lead Generation Worker Supervisor" | Select-Object TaskName, State
Unregister-ScheduledTask -TaskName "AI Lead Generation Worker Supervisor" -Confirm:$false
```

The supervisor checks every 10 seconds: desired `running` with no worker -> starts it;
desired `stopped` with a live worker -> stops it. The worker writes `.worker.pid`; the
Super Admin control is stored in `LocalWorkerControl`.

## Troubleshooting

| Symptom | Meaning | Fix |
|---|---|---|
| Worker badge offline | No heartbeat within 90s | Start the worker / check `.worker.env` tenant |
| `fetch failed` for a model | Model not installed (or Ollama down) | `Invoke-RestMethod http://127.0.0.1:11434/api/tags`; run `ollama list` |
| `MODEL_UNAVAILABLE` | The requested model is not in `/api/tags` | Use an installed model; do not download without approval |
| `NETWORK_ERROR` | Worker could not reach Ollama | Start Ollama (`ollama serve`) and retry |
| `CONNECTION_FAILED` | Ollama answered with an inference error | Read the shown error; check `ollama ps`/logs |
| No platform worker | Worker may be registered to a company | Choose the company under Credential scope before changing any worker settings |

## Windows commands for common operations

```powershell
ollama list                     # installed models
ollama serve                    # start Ollama (if not already running)
ollama ps                       # loaded models
Get-Process ollama*             # is Ollama running?
```

Do not run `ollama pull` for new models without owner approval, and never expose
port 11434 through a firewall, tunnel or reverse proxy.
