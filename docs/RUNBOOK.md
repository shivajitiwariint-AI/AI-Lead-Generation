# Operations runbook

Last updated: 2026-12-13 (Master Phase 14). Keep this current whenever a
deployment, secret or dependency changes. Never paste secret values here.

## 1. Service overview

| Item | Value |
|---|---|
| Product | AI lead-generation and sales automation (Next.js 14 App Router) |
| Production URL | `https://ai-lead-generation-lac.vercel.app` |
| Hosting | Vercel, project `ai-lead-generation`, region `sin1` |
| Database | TiDB Cloud (MySQL-compatible), database `ai_lead_gen` |
| Auth | NextAuth (credentials + OAuth), `AUTH_SECRET`/`NEXTAUTH_SECRET` |
| Background work | Vercel Cron (daily) + in-database job queue; optional `scripts/worker-local.js` |
| Repo | Branch `main` - treat the workspace as the source of truth |

## 2. Health and readiness

- **Liveness** `GET /api/health` - always fast, no dependencies. Returns
  `status`, `version` (commit), `environment`, `uptimeSeconds`, `timestamp`.
  A 200 means the process is serving requests. It never touches the database.
- **Readiness** `GET /api/ready` - checks the database with a 5s timeout.
  200 `{status:"ready"}` or 503 `{status:"not_ready", checks:{database:"failed"}}`.
  Use this for uptime monitors and load-balancer checks.
- Both are public by design and expose no tenant data or secrets.

Suggested monitor: alert when `/api/ready` is non-200 for 5 minutes, or when
`/api/health` is unreachable for 2 minutes.

## 3. Deploy and rollback

Deploy (production):

```powershell
vercel deploy --prod --yes
```

Rollback: redeploy the previous known-good deployment id, e.g.

```powershell
vercel redeploy dpl_<previous-id> --target production
```

or promote it in the Vercel dashboard. Each phase acceptance report records
the deployment id and rollback target (`docs/PHASE_ACCEPTANCE_REPORTS.md`).

Local production check:

```powershell
npm run build
npx next start -p 3001
```

Windows note: stop the local `next start` node process before
`prisma generate`/build, otherwise Prisma's engine DLL is locked (`EPERM`).
Find it with:

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'AI Lead Generation' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

## 4. Database and migrations

- Migrations live in `prisma/migrations/` and are applied with
  `npx prisma migrate deploy`. They are additive by policy; never edit an
  applied migration.
- **Take/verify a backup before any migration that could grow a table.**
  TiDB Cloud provides automated backups - confirm the retention window in the
  TiDB console (owner action).
- Never run destructive SQL (`DROP`, `TRUNCATE`, mass `DELETE`) on production
  without explicit approval. There is no automatic data deletion: subscription
  expiry only restricts writes.

**Restore drill (quarterly, on a scratch cluster - never over production):**

1. Restore the latest TiDB backup into a new cluster/database.
2. Point a local `.env` copy at the restored database (never commit it).
3. Run `npx prisma migrate status`, then `npm run build` and a read-only smoke
   (sign-in, leads list, reports).
4. Record restore time and any data-loss window in the readiness report.
5. Delete the scratch cluster when done.

## 5. Secrets and rotation

Stored in Vercel project environment variables (Production/Preview/Development)
and locally in `.env` (never committed).

| Secret | Used for | Rotation impact |
|---|---|---|
| `DATABASE_URL` | TiDB connection | Redeploy; rotate the DB user password in TiDB first |
| `AUTH_SECRET`/`NEXTAUTH_SECRET` | Sessions/JWT | All users are signed out |
| `CREDENTIAL_ENCRYPTION_KEY` | Encrypts stored provider/SMTP/WhatsApp secrets | **Back it up with the database.** Losing it makes stored credentials unreadable; users must re-enter them |
| `CRON_SECRET` | Cron endpoint + fallback calendar feed token | Cron keeps working after redeploy; calendar subscriptions become invalid |
| `CALENDAR_FEED_SECRET` | Calendar feed tokens | All calendar subscriptions must be re-subscribed |
| `WEBHOOK_SECRET`/`RESEND_WEBHOOK_SECRET` | Inbound email and bounce webhooks | Update the sender/provider configuration too |
| Payment gateway keys | Payment webhook | Reconfigure the gateway dashboard callback |
| SMTP credentials / `RESEND_API_KEY` | Email delivery | Sends fail until updated |
| AI provider keys | LLM calls | Falls back to the local engine (honestly labelled) |

After rotating: redeploy, hit `/api/health` and `/api/ready`, then run one
authenticated read and one gated write in preview.

## 6. Cron and queue operations

- Vercel Cron calls `GET /api/cron/dispatch-due-jobs` daily (`vercel.json`).
  It expires subscriptions, creates meeting reminders, claims due follow-ups,
  enqueues campaign research runs, runs the AI workflow and drains the queue.
- Authenticate manually with `Authorization: Bearer $CRON_SECRET` (never put
  the secret in shell history on a shared machine - prefer an env var).
- Job leases, dead letters and replay are built in (`docs/...Phase 7 report`).
  Inspect `/jobs` (authenticated) or `AutomationJob` rows; replay only after
  fixing the cause. A stuck job recovers after its lease expires.
- Sub-daily execution needs either a Vercel plan with finer cron or the local
  worker (`node scripts/worker-local.js`) on an always-on machine.

## 7. Logging and monitoring

- Server logs are single-line JSON from `lib/logger.ts` (Vercel dashboard →
  Deployment → Logs). Sensitive keys are redacted before writing; still, never
  log raw request bodies containing credentials.
- Business/security events are in the `AuditLog` table (`/audit-logs` in the
  app) and per-lead `LeadActivity`.
- `SENTRY_DSN` may be configured, but the Sentry SDK is not installed - Sentry
  is an owner action, not a working integration. Do not claim errors are
  monitored there.
- Suggested alerts: readiness failures, 5xx rate, cron invocation failures,
  email bounce/complaint rate, queue backlog/dead letters, AI budget near cap.
- AI spend is visible in `/ai-usage`; budgets are per tenant.

## 8. Incident response

1. **Assess:** `/api/health`, `/api/ready`, Vercel status page, recent deploys
   (`vercel ls`), and the Vercel logs for the failing function.
2. **Contain:** if a bad deploy is suspected, roll back to the last good
   deployment. If credentials may be leaked, rotate the affected secret(s)
   (section 5).
3. **Database:** if `/api/ready` reports `database: failed`, check TiDB status
   and connection limits; do not run destructive queries; restore only from a
   verified backup into a new cluster.
4. **Security event:** rotate secrets, review `AuditLog` for the tenant/action,
   add offending contacts to suppression, and document the timeline.
5. **Recover & verify:** health/ready 200, sign-in, leads list, cron with a
   valid secret, and one signed webhook (provider test mode) when applicable.
6. **Post-incident:** record cause, impact, fix, and follow-up in
   `docs/PRODUCTION_READINESS_REPORT.md`.

## 9. SLO targets (initial)

| Metric | Target |
|---|---|
| Availability (readiness) | 99.5% monthly |
| p95 API latency | < 2s (excluding AI generation) |
| Cron success | every daily run completes |
| Email provider acceptance | > 95% of approved sends |
| Queue dead letters | 0 unresolved after 24h |

These are targets, not measured history yet - wire them into a monitor first.

## 10. Known operating constraints

- Cron is daily on the current Vercel plan; campaigns with sub-daily schedules
  need a plan upgrade or the local worker.
- Rate limiting is in-memory per serverless instance (best effort); database
  locks/counters protect the money- and quota-critical paths.
- Single region (`sin1`); no multi-region failover.
- `npm audit` reports known advisories in `next` (fix requires a Next 16 major
  upgrade), `nodemailer`/`next-auth`, `postcss` and `zod`. Track and upgrade
  deliberately with a full regression run; do not blind-fix.
- External provider uptime (TiDB, Vercel, Resend/SMTP, AI providers, Meta)
  is outside our control; the app fails closed and labels fallbacks honestly.
