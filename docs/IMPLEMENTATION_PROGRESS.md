# Implementation Progress

## Ollama production release · 2026-12-13

- With owner approval, promoted `dpl_A4HpnFU7YGLv4Et89qXF9BEdRdhE` to
  `ai-lead-generation-lac.vercel.app`. Verified all 383 staged source files
  by hash. Only eight Ollama-related files differed among the build inputs.
  The release excluded local environment files, logs and test artifacts.
- Both the staged and public production health and database checks passed.
  Playwright verified the sign-in redirect and form. The owner confirmed
  **Medhavya → Worker online** in the signed-in Super Admin view. A read-only
  query confirmed Ollama was reachable with `qwen2.5:3b` installed.
- No worker restart, job submission, paid inference or database migration
  was performed. Production inference remains untested in this release.

## Ollama workspace selection and local gateway · 2026-12-13

- The platform card lists company workers. Super Admin selection now scopes
  status, worker control, model sync, test inference, polling and audit events.
  The worker heartbeat determines installed models for each workspace.
- Provider and model tests and assigned Ollama generation use the local queue.
  The cloud runner skips local jobs. Generation preserves the existing mock
  fallback and carries zero paid provider cost. No assignment changes were made.
- Local checks passed. Vitest covered 220 tests in 25 files, including 26
  Ollama tests. TypeScript passed. Next.js built all 55 static pages using
  the existing generated Prisma client and an isolated database setting.
  Playwright exercised the provider page with fixture responses for the
  platform, an online company and an offline company. The local worker script
  returned the expected answer from qwen2.5:3b in 4.72 seconds with a fake queue.
- The local server on port 3001 passed health, database readiness and sign-in
  redirect checks. The new read-only queries listed Medhavya online with one
  available model. No production jobs, settings changes, worker restart or
  deployment were initiated. Authenticated production UI verification remains
  pending a release. See `docs/OLLAMA_LOCAL_WORKER.md`.

## Status

Master Phase 14 (production hardening) is complete and deployed to production (Vercel `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc`): liveness and dependency-readiness probes, a redacting structured logger adopted across API routes, a document-level error boundary, HSTS/COOP security headers, an operations runbook, and a recorded supply-chain review. This completes the Master Phases 1-14 and Subscription S1-S6 programme; remaining items are owner actions (credentials, backups/Sentry, Next major upgrade), not code. Note: an earlier internal "Phase 2 build stabilization" milestone below predates the master numbering.

## Phase 1 — Verify current baseline (complete)

- Reconciled the audit's build-failure finding with recent successful Vercel deployments.
- `npm run type-check`: passed.
- `npm test`: passed — 4 files, 11 tests.
- `npm run build`: passed — compiled successfully, 51/51 static pages, all routes emitted.
- The four routes reported failing in the audit (`/admin/data-sources`, `/admin/ai-credentials`, `/ai-assignments`, `/admin/payments`) now compile and appear in the build route table.
- `npm run lint`: not runnable — no ESLint configuration exists; `next lint` prompts for interactive setup.
- First build attempt failed at `prisma generate` with `EPERM` because a local `next start -p 3001` process held `query_engine-windows.dll.node`. This was an environment lock, not a code failure. The server was stopped for the build, the build passed, and the server was restarted and health-checked.
- Evidence and root-cause detail: `docs/PHASE_ACCEPTANCE_REPORTS.md`.

## Master Phase 2 — Security and multi-tenant hardening (complete)

- Added centralized route guard `lib/api-guard.ts` (`authorizeTenant`, `authorizeSuperAdmin`, `authorizeResourceTenant`, `denyIfAiManual`) enforcing: authenticated + ACTIVE user, ACTIVE/TRIAL company, module entitlement (null `enabledModules` = limited starter set), permission keys, and AI operating-mode/kill-switch checks. Applied to leads (incl. `[id]` sub-resources), emails lifecycle, campaigns, team, agent run/takeover, conversations, chatbots, knowledge base, scoring profiles, research, social signals, data sources, SMTP, AI credentials, company profile, follow-ups, meetings, jobs, reports, audit/activity, and settings packs.
- Extended `AuthContext` with `operatingMode`, `automationPaused`, `tenantAiEnabled` so AI entry points can enforce mode server-side.
- Fixed cross-tenant leaks: `GET /api/v1/jobs` trusted a `tenantId` query param; `GET/PUT /api/v1/admin/ai/budgets` exposed/allowed editing every tenant's budget. Both now pin non-super-admins to their own workspace.
- Fixed ownership gaps: lead-activity and follow-up creation now verify the lead belongs to the caller's workspace; follow-up idempotency is tenant-scoped; `POST /api/v1/messages` verifies referenced lead/conversation ownership and no longer accepts a client-supplied `approvedBy`.
- Secured webhooks/scheduler: `/api/bounce` was unauthenticated (anyone could poison a tenant's suppression list) — now requires the shared webhook secret, fails closed, rate-limited, Zod-validated, tenant-verified. `/api/cron/dispatch-due-jobs` now fails closed when `CRON_SECRET` is unset (previously `Bearer undefined` matched) and accepts GET for Vercel Cron; middleware allowlists `/api/cron` and `/api/bounce` so secret-authenticated callers reach the handlers.
- Enforced plan limits (`maxLeads`, `maxUsers`, `maxCampaigns` from `Plan.limits` / active subscription) with a per-tenant MySQL advisory lock (`lib/plan-limits.ts`): lead create, CSV import, token ingest (new leads), social-signal conversion, team invites, campaign creation.
- Added `lib/api-guard.test.ts` (27 tests): permission/module/status matrix, cross-tenant denial, AI-mode enforcement, plan-limit behaviour with a fake client, and a route-coverage test asserting every non-public API route references a guard.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 2 report).

## Phase 2 — Build stabilization (complete, internal milestone)

- Reproduced the original route-build failures and confirmed the route modules themselves compile.
- Identified and cleared the active dev-server/Prisma engine file lock.
- Fixed local NextAuth callback routing for port 3001.
- Added plain-HTTP localhost handling for NextAuth cookies while preserving Secure cookies for production HTTPS URLs.
- Verified Data Sources, LLM Keys, AI Assignments, and Payments under the super-admin account.
- Added route-presence and authentication URL regression tests.
- See `docs/business-readiness/PHASE_02_BUILD_STABILIZATION_REPORT.md`.

## Completed baseline (from audit)

- Repository structure mapped.
- Package and runtime dependencies identified.
- Prisma schema and migration inventory reviewed.
- Authentication, tenant, and RBAC implementation reviewed.
- API route inventory reviewed.
- AI gateway, mock engine, discovery, qualification, email, orchestrator, jobs, and webhooks reviewed.
- Test baseline run.
- Production build baseline run.
- Existing dirty/untracked workspace changes preserved.

## Master Phase 3 — Real versus mock separation (complete in code; migration pending approval)

- `Lead.dataOrigin` + `Lead.verificationStatus` (additive migration `20261212120000_lead_provenance`, evidence-only backfill; NOT applied to TiDB without approval).
- Production discovery fails closed: no live candidates → honest empty result; AI-invented candidates only under dual demo opt-in (`criteria.syntheticDemo` + `ALLOW_SYNTHETIC_DISCOVERY=true`), tagged `mock_demo`.
- Orchestrator outreach/meetings exclude `mock_demo`/`unknown` origins and `invalid`/`needs_review` states; all lead-creation sites tagged by origin; research creation now capacity-locked.
- Reports split by origin/verification (API + UI); leads list filters by both.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 3 report).

## Master Phase 4 — Medhavya catalogue (complete, deployed)

- Typed catalogue normalizer + 15-offering Medhavya seed (no invented prices/URLs); matching uses active offerings only; company UI edits all catalogue fields; setup script merged 15 offerings into the Medhavya tenant (verified via API locally and on live production).
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 4 report).

## Master Phase 5 — Genuine discovery (complete, deployed)

- Discovery taxonomy + fail-closed per-type sourcing; per-lead provider/URL/evidence/observed-vs-inferred/recommended-product/confidence fields; explicit-only budgets/deadlines; migration applied; deployed `dpl_9QKRmj6nSim6XEWQHwUUJyeAHntV`. Live smoke proved fail-closed honesty (Places 403 → 0 created, nothing invented).
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 5 report).

## Master Phase 6 — Email & approval enforcement (complete, deployed)

- Content-hash approval binding + reapproval on edit/dispatch mismatch; dispatch-time provenance/suppression/recipient checks; atomic claim + 10/day tenant cap (`EMAIL_DAILY_CAP_PER_TENANT`); provider_accepted vs delivered honesty via Resend events; simulated only under `ALLOW_SIMULATED_EMAIL`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 6 report).

## Master Phase 7 — Scheduler & queue (complete, deployed)

- Leases + heartbeat, execution timeoutu, stale recovery, dead-letter + authorized replay, per-tenant gates/caps, jobs summary API; migration applied; deployed `dpl_VKeqwBdzvgBZ7AG8kzBW73t3TrF2`. Cron cadence stays daily (plan-bound; local worker script provided).
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 7 report).

## Master Phase 8 — Medhavya pilot (complete, deployed)

- Dual-flag pilot (tenant `targetMarket.pilot` + `PILOT_ENABLED`), daily targets enforced as orchestrator caps, dry-run workflow end-to-end; deployed `dpl_G1H5WQ7mFhdHSB5X9BPvjoZDWy8v` with pilot on in dry-run mode for the Medhavya tenant.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 8 report).

## Subscription programme S1–S6 (complete, deployed)

- Audit → catalogue (annual/support, quota semantics) → registration Free subscriptions + lifecycle policy → enforcement completion (subscription gate, documents/email/AI plan quotas, cron expiry) → admin + company dashboards, Medhavya internal Enterprise → billing lib + verified payment webhook. Migration applied; setup scripts executed (plans synced, 3 Free backfills, Medhavya internal Enterprise); deployed `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ`; 104/104 tests. Docs: `SUBSCRIPTION_ARCHITECTURE.md`, `PLAN_FEATURE_MATRIX.md`, `ENTITLEMENT_ENFORCEMENT_REPORT.md`, `SUBSCRIPTION_TEST_REPORT.md`, acceptance reports above.

## Master Phase 9 — Campaign and follow-up execution (complete, deployed)

- Campaign settings normalizer + idempotent audience snapshot (`lib/campaigns.ts`); start/pause API/UI, campaign detail reporting page, per-campaign daily discovery/communication caps in cron/orchestrator; campaign-driven research runs execute through the existing worker with all provenance/quota/approval gates.
- Follow-up lifecycle (`lib/followups.ts`): pending → draft_generated → pending_approval → approved → sent → completed/failed/canceled, always with an outcome; stop conditions for replies/suppression/terminal states/manual takeover/campaign pause; approval/send/webhook handlers mirror status. Orchestrator and `followup.dispatch` worker use the lifecycle (no silent completion); cron no longer strands tasks.
- Migration `20261213130000_campaign_followup_lifecycle` applied (additive); `campaigns`/`followups` tests added (115/115 suite); deployed `dpl_AC5CryYmbqLfvRVi75rSkVT5pyZ6`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 9 report).

## Master Phase 10 — Reply detection and AI analysis (complete, deployed)

- Signed inbound webhook (`/api/webhooks/inbound-email`) with HMAC verification, fail-closed secret, rate limit, tenant check and event-id/content-hash idempotency; matches leads by sender email then by referenced outbound provider message id.
- `lib/replies.ts`: deterministic intent/sentiment/urgency/action classification with quoted-history stripping; optional non-mock AI refinement recorded as `source:"ai"`; unsubscribe never delegated to a model.
- Reply effects: sequence cancellation with outcomes, stale draft rejection, lead status `replied`/`lost`/`unsubscribed`, tenant-scoped suppression, lead activity + audit. Out-of-office is recorded without stopping the sequence.
- Tenant-isolation fix: suppression uniqueness moved from global `contactHash` to `(tenantId, contactHash)` (migration `20261213140000_reply_detection`, applied) and both bounce upserts repaired; replies API + `/emails/replies` UI + sidebar entry added; outbound email list excludes inbound.
- Tests: `lib/replies.test.ts` (11); suite 126/126; deployed `dpl_EFnJQWBfHPAeGToFaiCGMt4n6CDK`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 10 report).

## Master Phase 11 - CRM and revenue management (complete, deployed)

- Opportunity facts on the lead (amount, expected close, closed date, payment status, lost reason) with tenant indexes; won/unsubscribed terminal transitions enforced in the API and shared vocabulary (`lib/lead-status.ts`); marking a lead won requires a recorded amount.
- Human CRM tasks (`LeadTask`) with tenant-scoped CRUD API and a lead-page panel, recorded as lead activities and audit events; automated sequences stay in `FollowupTask`.
- Revenue attribution (`lib/revenue.ts`): genuine won revenue only for recorded amounts on genuine origins; mock/demo/unknown reported apart; paid vs outstanding split; attribution by source, first-linked campaign, payment status and close month. `/revenue` dashboard + `GET /api/v1/revenue`; pipeline and campaign reporting show recorded values with demo deals excluded; reports conversion uses genuine leads.
- Tests: `lib/crm-revenue.test.ts` (11); suite 137/137; migration `20261213150000_crm_revenue` applied; deployed `dpl_FENCCLg4351D1xvaKAys1Ppmodox`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 11 report).

## Master Phase 12 - Meeting and calendar integration (complete, deployed)

- Meeting fields for timezone/location/link/outcome/cancel reason/reminder state; validated proposed -> scheduled -> completed/canceled lifecycle with terminal states and window/timezone checks (`lib/meetings.ts`).
- Create/update APIs with tenant-owned lead checks, transition rules, required cancel reason/completion outcome, lead-status side effects through the Phase 11 rules, idempotent next-step tasks, activity + audit.
- Calendar interoperability without OAuth: RFC 5545 ICS export per meeting, Google/Outlook deep links, signed read-only tenant feed (`/api/calendar/<token>`, fails closed without a secret), subscription URL API for owners/admins. No sync is simulated.
- Cron reminder pass (CAS on `reminderSentAt`, one reminder task + activity, no external sends); meetings UI with scheduling, reschedule/complete/cancel actions and calendar actions; lead page meeting list.
- Tests: `lib/meetings.test.ts` (14); suite 151/151; migration `20261213160000_meeting_calendar` applied; deployed `dpl_H8rBrk7FxFDufwuqHPYE3GBHFiU3`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 12 report).

## Master Phase 13 - Optional WhatsApp integration (complete, deployed)

- Signed inbound Cloud API webhook (constant-time verify token, HMAC signature, tenant mapping by phone number id, tenant-signed cross-write prevention), idempotent message storage, phone-based lead matching, shared reply classification and sequence-stop logic (extracted from Phase 10), phone-hash suppression, activity + audit.
- Outbound reuses the Message approval lifecycle (hash-bound): draft API, approval queue item, channel dispatch in the existing send endpoint with consent-or-customer-initiated, suppression, encrypted tenant credentials, daily cap, atomic claim, and provider_accepted/delivered/read/failed honesty. No simulated delivery.
- Encrypted per-tenant configuration API (masked output) and a real WhatsApp card on Integrations. No migration needed.
- Tests: `lib/whatsapp.test.ts` (14); suite 165/165; deployed `dpl_GRd2tyoeYf8DZKRjSB9f2Tx8Mc36`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 13 report).

## Master Phase 14 - Production hardening (complete, deployed)

- Liveness `/api/health` (no dependencies, commit/environment/uptime) and readiness `/api/ready` (database check with timeout, 503 on failure).
- `lib/logger.ts`: single-line JSON logs with deep secret redaction; all 19 API routes that logged errors now use it. `app/global-error.tsx` document-level boundary. HSTS, COOP and other security headers; `X-Powered-By` disabled.
- `docs/RUNBOOK.md`: deploy/rollback, migrations, backup/restore drill, secret rotation impacts, cron/queue ops, monitoring, incident response, SLO targets, known constraints. `npm audit` findings recorded (Next 16 major upgrade needed for framework fixes).
- Tests: `lib/logger.test.ts` (5); suite 170/170; deployed `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc`.
- Evidence: `docs/PHASE_ACCEPTANCE_REPORTS.md` (Master Phase 14 report + programme summary).

## In progress

- None - the Master Phases 1-14 and Subscription S1-S6 programme is complete.

## Data-source connectivity verification (2026-12-13)

- Tested the stored platform credentials with minimal, non-billable requests: Apollo, Hunter, PageSpeed and YouTube are connected; Google Places (New) returns 403 ACCESS_DENIED (the same key works for YouTube, so the key is valid). Genuine discovery is blocked until Places API (New) is enabled/allowed/billed.
- Implemented accurate connection statuses (never "Connected" from a saved key alone), persisted test results, per-provider Test buttons in the Super Admin matrix and company Integrations cards, and per-company/platform daily provider-call metering (`DataSourceUsage`, atomic counters, plan `dataSourceDaily`, env global cap, fail-closed).
- Migration `20261213170000_data_source_health` applied.

## Centralized integration connectivity testing (2026-12-13, deployed)

- Generalized Test Connection to AI providers/models: per-scope `AITestResult` storage (platform vs company), provider-level and selected-model inference tests, error classification (401/403/429/billing/quota/model/network), budget gate before any call, and invalidation on credential/provider/model changes.
- New status vocabulary and reusable badge/details/health-summary components; Test All Configured Integrations on the Data Sources and AI Providers admin pages (sequential, cost disclosure, confirm step); company admins can test their effective LLM key.
- Data-source and AI test endpoints are RBAC-guarded, tenant-scoped and rate-limited; no billable AI test was executed (INR 0 additional budget).
- Migration `20261213180000_ai_test_results` applied (additive).
- Evidence: `docs/INTEGRATION_CONNECTIVITY_IMPLEMENTATION_REPORT.md`, `docs/INTEGRATION_TEST_REPORT.md`, `docs/OWNER_ACTION_REQUIRED.md`.

## Ollama local worker bridge (2026-12-13)

- The deployed app never dials the owner's localhost. `scripts/worker-local.js` is a trusted Windows worker that connects outbound to TiDB, heartbeats (`LocalWorker`), syncs installed models from `GET /api/tags`, claims tenant-scoped `ollama.sync_models`/`ollama.inference` jobs atomically, calls `POST /api/chat` at 127.0.0.1:11434 and writes validated results (`LocalInferenceRun`). Port 11434 stays private; no fallback to paid providers.
- `qwen2.5:3b` registered and marked available; 11 uninstalled Ollama models marked unavailable with a reason (kept, not deleted, so assignments/history survive). Verified end-to-end: worker answered "OK" in 4062ms and the run/job completed in TiDB.
- App surfaces: `/api/v1/ollama/status|sync|test|runs/[id]` (tenant-guarded, rate-limited, daily run cap) and an Ollama worker card on AI Providers with online/offline, heartbeat, installed models, Sync Models and a real Test Inference. The Ollama provider Test button now points at the worker test.
- Tests: `lib/ollama-worker.test.ts` (11); suite 205/205; migration `20261213190000_ollama_local_worker` applied.
- Docs: `docs/OLLAMA_LOCAL_WORKER.md` (setup, start/stop, verification, Task Scheduler, troubleshooting).

## Ollama embedding model integration (2026-12-13)

- `nomic-embed-text:latest` (768-dim, capability `embedding`) was synced from the worker and registered in the AI Models catalogue; 11 uninstalled models stayed marked unavailable. The worker runs `POST /api/embed`, validates finite numeric vectors and stores model + dimensions with the vector.
- Capability rules (`lib/ai/model-capabilities.ts`): the Embeddings module accepts only embedding-capable models with no fallback; chat modules reject embedding-only models. The AI setup test now verifies Embeddings with a real embedding request instead of a chat call.
- Medhavya's Embeddings assignment was set to `nomic-embed-text:latest` after a successful worker run (768 dimensions, 552 ms); the other seven module assignments were verified unchanged.
- Verified end-to-end through the worker: cloud-queued run → local `/api/embed` → validated vector written back to TiDB. Tests 254/254; type-check and build pass. Prepared for owner-approved deployment.

## Not yet implemented

- No queued code phases. Owner actions remain (see below and `docs/RUNBOOK.md`).
- Owner actions outstanding: enable Places API (New) for the platform Google key; fill demo URLs/prices per Medhavya offering; configure a real mailbox + approved test recipient for end-to-end mail verification; forward inbound mail to the signed reply webhook; decide on sub-daily cron (plan upgrade or local worker); configure real payment gateway keys if online activation is wanted (webhook receiver is ready); set a dedicated `CALENDAR_FEED_SECRET` for independent calendar-feed token rotation.
- Phase 13: optional WhatsApp (code ready; owner must add Cloud API credentials to Integrations to use it).
- Phase 14: production hardening.

## Validation evidence

- `git rev-parse HEAD`: `ce3f5c4f88d3fe780b062eaa743d787cad20149f` (branch `main`), plus preserved uncommitted workspace work.
- Runtime: Node `v24.21.0`, npm `11.19.0`, Next `14.2.14`, Prisma `5.22.0`, MySQL 8.
- `npm run type-check`: passed.
- `npm test`: passed (4 test files, 11 tests).
- `npm run build`: passed (compiled successfully, 51/51 static pages).
- Local production server `next start -p 3001`: restored, `/api/health` returns `200`.
- Master Phase 2 (2026-12-12): `npm run type-check` passed; `npm test` passed (5 files, 38 tests, incl. 27 new guard/plan-limit tests); `npm run build` passed twice (51/51 pages). Live unauthenticated probes against localhost:3001: session APIs redirect/401, cron GET without secret → 401, bounce POST without secret → 401. Local server restored, `/api/health` → 200.
- Master Phase 3 (2026-12-12): `npx prisma validate` passed; `npm run type-check` passed; `npm test` passed (6 files, 50 tests, incl. 12 new provenance tests); `npm run build` passed (51/51 pages). Migration initially withheld (TiDB production-grade), then **applied** the same day under the user's explicit all-actions permission; local + live authenticated smoke passed afterwards.
- Master Phase 4 (2026-12-12): type-check passed; tests 59/59 (7 files); build passed; catalogue script dry-run + `--execute` on Medhavya tenant (15 offerings); Vercel production deployment `dpl_2fSngCiu6sErEog3R6osjxixV74N` Ready and aliased to the live URL; live login/profile smoke passed (products=15). User also recorded the standing instruction to execute phases without asking (stored in `AGENTS.md`).
- Master Phase 5 (2026-12-12): type-check/tests 71/71/build passed; migration `20261212130000_discovery_provenance` applied; local smoke (login, leads 200, invalid discoveryType 400, fail-closed Places-403 run with 0 created); deployed `dpl_9QKRmj6nSim6XEWQHwUUJyeAHntV`, live health 200.
- Master Phase 6 (2026-12-12): type-check/tests 80/80/build passed; local smoke (login, emails 200, bogus send 400 — no mail sent); deployed `dpl_vHuqKzkzq7GWkzMxDRjPHDXZVzWx`, live health 200.
- Master Phase 7 (2026-12-12): type-check/tests 86/86/build passed; migration `20261212140000_job_leases` applied; local smoke (jobs summary 200, bogus replay 404); deployed `dpl_VKeqwBdzvgBZ7AG8kzBW73t3TrF2`, live health 200.
- Master Phase 8 (2026-12-12/13): type-check/tests 91/91/build passed; pilot config written to Medhavya tenant; local dry-run smoke 200 (0 sent); `PILOT_ENABLED=true` set in Vercel Production env; deployed `dpl_G1H5WQ7mFhdHSB5X9BPvjoZDWy8v` (verified via `vercel inspect` after client interruption; live health 200).
- Subscription S1–S6 (2026-12-13): type-check/tests 104/104/build passed; migration `20261213120000_subscription_catalogue` applied; setup-plans/subscriptions/internal executed (Medhavya → Enterprise internal, others Free); local + live smoke (`subscriptions/me` Enterprise/internal 200, bogus payment webhook 401, pricing copy correct); deployed `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ`, live health/login 200.
- Master Phase 9 (2026-12-13): type-check/tests 115/115 (14 files, +11 campaign/follow-up tests)/build passed; migration `20261213130000_campaign_followup_lifecycle` applied (additive); local smoke health 200, campaigns/campaign detail auth 307, cron no-secret 401; deployed `dpl_AC5CryYmbqLfvRVi75rSkVT5pyZ6` Ready/aliased, live health 200, cron 401.
- Master Phase 10 (2026-12-13): type-check/tests 126/126 (15 files, +11 reply tests)/build passed; migration `20261213140000_reply_detection` applied (suppression composite unique + message direction index); runtime composite upsert verified with rollback; local smoke health 200, invalid HMAC 401, valid HMAC + unknown tenant 404, replies surfaces 307; deployed `dpl_EFnJQWBfHPAeGToFaiCGMt4n6CDK` Ready/aliased, live health 200.
- Master Phase 11 (2026-12-13): type-check/tests 137/137 (16 files, +11 CRM/revenue tests)/build passed; migration `20261213150000_crm_revenue` applied (additive: 6 lead columns, 2 indexes, LeadTask table); runtime probe verified LeadTask round-trip and deal columns with a rolled-back transaction; local smoke health 200, revenue/pipeline/task surfaces 307; deployed `dpl_FENCCLg4351D1xvaKAys1Ppmodox` Ready/aliased, live health 200.
- Master Phase 12 (2026-12-13): type-check/tests 151/151 (17 files, +14 meeting/calendar tests)/build passed; migration `20261213160000_meeting_calendar` applied (additive); local smoke health 200, signed calendar feed 200 `text/calendar`, bad/garbage tokens 404, meetings surfaces 307; deployed `dpl_H8rBrk7FxFDufwuqHPYE3GBHFiU3` Ready/aliased, live health 200, `/api/calendar/garbage` 404.
- Master Phase 13 (2026-12-13): type-check/tests 165/165 (18 files, +14 WhatsApp tests)/build passed; no migration; local smoke health 200, wrong verify token 403, unsigned webhook POST 401, integrations/admin/send surfaces 307; deployed `dpl_GRd2tyoeYf8DZKRjSB9f2Tx8Mc36` Ready/aliased, live health 200, wrong verify token 403.
- Master Phase 14 (2026-12-13): type-check/tests 170/170 (19 files, +5 logger tests)/build passed; no migration; local smoke health 200, ready 200 (`database ok`), HSTS/COOP present, no `X-Powered-By`; deployed `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc` Ready/aliased, live health 200 (`ce3f5c4`), ready 200 (`database ok`, 208ms).
- Integration connectivity testing (2026-12-13): type-check/tests 194/194 (23 files, +24 integration/status/logger tests)/build passed; migrations `20261213170000_data_source_health` and `20261213180000_ai_test_results` applied (additive); live non-billable probes: Apollo/Hunter/PageSpeed/YouTube connected, Places 403 ACCESS_DENIED; deployed `dpl_2QtsPy2jaGG9btVUTzrDGUARYiR8` Ready/aliased, health/ready 200. No billable AI inference test was run (INR 0 budget).

## Intelligent Evidence Auto-Fill (2026-12-14)

- Implemented approved-ICP auto-population, qualification preview, PDF/DOCX/TXT/CSV import, SSRF-safe authorized HTTPS URL import, optional local Ollama grounding, and an authorized RSS/Atom/JSON requirement-feed reader. Deterministic extraction always wins; AI values need a verbatim source excerpt; manual values are preserved unless explicitly replaced.
- Security: tenant-scoped and permission-guarded routes, per-tenant/per-user rate limits, HTTPS-only SSRF protection with DNS/redirect revalidation, 2 MB URL/feed and 5 MB document caps, 12 s retrieval timeout, prompt-injection fencing, and a middleware fix so unauthenticated API calls return JSON `401` instead of an HTML redirect that surfaced as `405`.
- No database migration and no paid API spend. Local Ollama `qwen2.5:3b` verified separately with `OLLAMA_LIVE=1`; ungrounded model values were rejected.
- Validation: type-check passed; `npm test` 390 passed / 1 skipped (45 files); isolated TiDB integration 13/13 (2 files); production build 58/58 pages; browser acceptance 21/21 on a clean scratch database. Evidence: `docs/EVIDENCE_AUTO_FILL_IMPLEMENTATION_REPORT.md`, `docs/EVIDENCE_AUTO_FILL_ACCEPTANCE_REPORT.md`, `docs/AUTOMATED_REQUIREMENT_DISCOVERY_REPORT.md` and `docs/evidence-autofill/`.
- Not verified live: a genuine third-party requirement feed (owner authorization required) and authenticated production verification (owner session required). No production data was modified and no outreach was sent.
- Deployed 2026-12-14 as `dpl_93YRMkTdLCqJY5zmYxFcBVrwDqGg` (commit `2c9275c`), aliased to `https://ai-lead-generation-lac.vercel.app`. Post-deploy: health 200, ready 200 (`database ok`), sign-in page 200, unauthenticated evidence extraction returns JSON 401. No migration.

## Smart Discovery - one-click Research (2026-12-15)

- Research now opens with Smart Discovery: approved ICP selection (all approved profiles, unapproved disabled), ICP-defaulted location, maximum results and Find Customers with AI. The complete prior workbench, sources, schedules and run history are preserved under Advanced settings.
- Authorized requirement feeds are saved per tenant (`discovery_feed` ResearchSource rows), reused automatically, explicitly authorized, revocable and audited. Feed entries are filtered by the existing engine; rejected entries keep their reasons. Relevant entries become unapproved evidence drafts; owner approval requires explicit source authorization, and CRM acceptance reuses the existing capacity/duplicate/audit paths.
- Bounded async runs expose stages, progress, cancel, retry, duplicate protection and zero-cost usage; no paid provider is called and nothing is approved automatically.
- Validation: type-check passed; 397 unit tests passed (1 opt-in Ollama test skipped); 13 isolated TiDB integration tests passed; production build 58/58 pages; Smart browser acceptance 11/11; Evidence Auto-Fill regression 21/21. Evidence: `docs/SMART_DISCOVERY_ACCEPTANCE_REPORT.md`, `docs/SMART_DISCOVERY_BROWSER_RESULTS.json`, `docs/smart-discovery/`.
- NOT deployed; awaiting owner approval.

## Smart Discovery feed extraction fix (2026-12-15)

- Buyer organizations embedded in feed prose and structured feed metadata are now extracted; collapsed feed lines are re-split before labels so values no longer swallow the rest of an entry.
- Rejection diagnostics now lead with the qualification engine's reason (product, industry, location, excluded keyword, expired, withdrawn, minimum score, ...); missing organization is a secondary note and primary only when the entry is otherwise eligible.
- Staged workflow: cheap relevance pass, then a bounded grounded local-Ollama attempt (max 1 entry, 20 s budget) for promising entries only, validated against source excerpts; deterministic values win and worker failure falls back explicitly.
- Validation: type-check passed; 402 unit tests passed (1 opt-in Ollama test skipped); 13 isolated TiDB integration tests passed; build 58/58 pages; Smart browser acceptance 11/11 with production-like fixtures; Evidence Auto-Fill regression 21/21. Report: `docs/SMART_DISCOVERY_FEED_EXTRACTION_FIX_REPORT.md`.
- NOT deployed. Live FreeTender re-run and keyword/pagination confirmation remain owner actions.
