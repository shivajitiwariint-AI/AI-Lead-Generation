# Phase Acceptance Reports

Each report records scope, root causes, changes, files, migrations, tests, results, blockers, security, cost, and rollback.

---

## Phase 1 — Verify current baseline

**Date:** 2026-12-12
**Status:** Complete

### Scope

Reconcile the audit's local build failure with successful Vercel deployments; establish a trustworthy baseline of Git revision, runtime, environment requirements, tests, and build.

### Root causes

1. **Reported build failure is stale.** The four routes in the audit (`/admin/data-sources`, `/admin/ai-credentials`, `/ai-assignments`, `/admin/payments`) exist in the current working tree and compile. The build's route table now includes all four, consistent with recent successful Vercel deployments.
2. **First build attempt failed at `prisma generate` with `EPERM`.** A local `next start -p 3001` process (PID 10408) held `node_modules/.prisma/client/query_engine-windows.dll.node`. This is a Windows file-lock environment issue, not a source defect. Stopping the process allowed generation and the full build to pass.
3. **Lint is not configured.** `npm run lint` invokes `next lint`, which prompts for interactive ESLint setup. No `.eslintrc*` exists.

### Changes implemented

- Documentation only. No application code, schema, migration, or dependency changes were needed for Phase 1.
- Narrowed the audit-only restriction in `AGENTS.md` to the authorized implementation scope while preserving the no-deploy, no-destructive-data, no-paid-service, no-external-send safeguards.

### Files modified

- `AGENTS.md`
- `docs/IMPLEMENTATION_PROGRESS.md`
- `docs/NEXT_TASK.md`
- `docs/MASTER_IMPLEMENTATION_PLAN.md`
- `docs/PRODUCTION_READINESS_REPORT.md`
- `docs/PHASE_ACCEPTANCE_REPORTS.md` (new)

### Database migrations

None added or applied in Phase 1. The working tree already contains user-authored, uncommitted billing/payment migrations; they were preserved and not applied.

### Tests added

None. Existing suite executed.

### Test and build results

| Command | Result |
|---|---|
| `npm run type-check` | Passed |
| `npm test` | Passed — 4 files, 11 tests |
| `npm run build` | Passed — compiled successfully, 51/51 static pages |
| `npm run lint` | Not runnable — no ESLint configuration |
| `/api/health` on restored localhost:3001 | `200` |

### Baseline facts

- Git revision: `ce3f5c4f88d3fe780b062eaa743d787cad20149f` on `main`, plus preserved uncommitted workspace work.
- Runtime: Node `v24.21.0`, npm `11.19.0`, Next `14.2.14`, Prisma `5.22.0`, MySQL 8.
- Environment names required (values never recorded): `DATABASE_URL`, `AUTH_SECRET`, `NEXTAUTH_URL`, `APP_URL`, `CREDENTIAL_ENCRYPTION_KEY`, `CRON_SECRET`, provider keys (`GROQ_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `XAI_API_KEY`, `OLLAMA_*`), `RESEND_API_KEY`, `INGEST_API_KEY`, webhook secrets, optional `REDIS_URL`.

### Remaining blockers

- ESLint configuration missing; lint cannot gate CI yet. Decide whether to add a minimal config in a later phase.
- Uncommitted billing/payment work exists in the workspace and is not part of the audited baseline.
- Cron cadence (`vercel.json` daily) versus documented five-minute expectation is unresolved; scheduled for Phase 7.
- RBAC/ownership gaps remain; scheduled for Phase 2.

### Security considerations

- No secrets were read into documentation or logs.
- No external communications, webhook deliveries, production writes, or deployments were performed.
- A pre-existing local server was stopped only to release a file lock and was restarted and health-checked.

### Cost impact

None. No paid services or provider calls were made.

### Rollback

Revert the documentation files listed above. No code, schema, or data rollback is required.

---

## Master Phase 2 — Security and multi-tenant hardening

**Date:** 2026-12-12
**Status:** Complete

### Scope

Standardize authentication, permission, tenant-ownership, module-entitlement, company-status, AI-mode, webhook, and plan-limit enforcement across every API route; fix cross-tenant leaks; add isolation/permission tests.

### Root causes found

1. **Authentication-only routes.** Many tenant routes checked only `isAuthenticated`; read-only analysts could mutate/send, and module-disabled companies retained full API access (module gating was UI-only).
2. **Client-trusted tenant selectors.** `GET /api/v1/jobs` accepted any `tenantId` query param; `GET/PUT /api/v1/admin/ai/budgets` returned and edited every tenant's AI budget for any signed-in settings user.
3. **Unauthenticated bounce webhook.** `POST /api/bounce` accepted any `tenantId` + email, letting anyone poison any company's suppression list.
4. **Fail-open cron secret.** `POST /api/cron/dispatch-due-jobs` compared against `Bearer ${CRON_SECRET}`; with the env var unset, the literal header `Bearer undefined` authenticated. Middleware also redirected session-less cron calls before the handler, and Vercel Cron's GET was unsupported (POST-only route).
5. **Ownership gaps.** Lead-activity/follow-up creation did not verify the lead belonged to the caller's workspace; follow-up idempotency lookup was global; `POST /api/v1/messages` accepted foreign lead/conversation IDs and a client-supplied `approvedBy`.
6. **Plan limits unenforced.** `Plan.limits` (`maxLeads`/`maxUsers`/`maxCampaigns`) were stored but never checked.

### Changes implemented

- New `lib/api-guard.ts`: `authorizeTenant` (401 unauthenticated; 403 inactive user, suspended/inactive company, module disabled, missing permission; AI-mode/p pause checks), `authorizeSuperAdmin`, `authorizeResourceTenant` (404 cross-tenant, no existence leak), `denyIfAiManual`.
- `AuthContext` extended with `operatingMode`, `automationPaused`, `tenantAiEnabled`.
- Guard applied across tenant routes: leads + `[id]` sub-resources (`leads:read/write/delete`), email lifecycle (`messages:read/send/approve`), campaigns, team (`users:*`, `maxUsers`), agent run (AI + pause enforced) / takeover, conversations, chatbots, knowledge base, scoring profiles, research runs/sources (AI-enforced), social signals + discover (AI-enforced) + convert (plan-limited), data sources, SMTP, tenant AI credentials, company profile, follow-ups, meetings, jobs (tenant pinned; mutations need `settings:write`), reports, audit logs (`audit:read`), activity feed (module-gated for all roles), settings packs (real-estate, software-outreach, search-schedules), messages (ownership-verified refs, `approvedBy` forced null).
- Budgets endpoint pinned to caller's tenant for non-super-admins on read and write.
- `/api/bounce`: shared-secret auth (constant-time), fail-closed when unconfigured, per-IP rate limit, Zod validation, tenant existence check, rejection auditing, `safeError` responses.
- Cron: fail-closed secret check with constant-time compare; GET alias for Vercel Cron; middleware allowlists `/api/cron` and `/api/bounce` (both self-authenticate in-handler).
- New `lib/plan-limits.ts`: effective-plan resolution (active subscription → tenant plan), limit parsing (missing/negative = unlimited), per-tenant MySQL `GET_LOCK` capacity transaction. Enforced on lead create, CSV import, ingest (new leads; token path also gained tenant-status + session-permission checks), social-signal conversion, team invites, campaign creation.

### Files modified

- New: `lib/api-guard.ts`, `lib/plan-limits.ts`, `lib/api-guard.test.ts`
- Auth context: `lib/auth-helpers.ts`
- Routes: `app/api/bounce/route.ts`, `app/api/cron/dispatch-due-jobs/route.ts`, `middleware.ts`, `app/api/v1/activity/route.ts`, `app/api/v1/admin/ai/budgets/route.ts`, `app/api/v1/agent/run/route.ts`, `app/api/v1/agent/takeover/route.ts`, `app/api/v1/ai-credentials/route.ts`, `app/api/v1/audit-logs/route.ts`, `app/api/v1/campaigns/route.ts`, `app/api/v1/campaigns/[id]/route.ts`, `app/api/v1/chatbots/route.ts`, `app/api/v1/chatbots/[id]/route.ts`, `app/api/v1/company-profile/route.ts`, `app/api/v1/conversations/route.ts`, `app/api/v1/conversations/[id]/messages/route.ts`, `app/api/v1/data-sources/route.ts`, `app/api/v1/data-sources/[key]/route.ts`, `app/api/v1/emails/route.ts`, `app/api/v1/emails/[id]/route.ts`, `app/api/v1/emails/[id]/approve/route.ts`, `app/api/v1/emails/[id]/reject/route.ts`, `app/api/v1/emails/[id]/send/route.ts`, `app/api/v1/followups/route.ts`, `app/api/v1/followups/[id]/route.ts`, `app/api/v1/jobs/route.ts`, `app/api/v1/jobs/[id]/route.ts`, `app/api/v1/knowledge-documents/route.ts`, `app/api/v1/knowledge-documents/[id]/route.ts`, `app/api/v1/leads/route.ts`, `app/api/v1/leads/import/route.ts`, `app/api/v1/leads/ingest/route.ts`, `app/api/v1/leads/[id]/route.ts`, `app/api/v1/leads/[id]/activities/route.ts`, `app/api/v1/leads/[id]/assign/route.ts`, `app/api/v1/leads/[id]/control/route.ts`, `app/api/v1/leads/[id]/followups/route.ts`, `app/api/v1/leads/[id]/qualify/route.ts`, `app/api/v1/meetings/route.ts`, `app/api/v1/meetings/[id]/route.ts`, `app/api/v1/message-templates/route.ts`, `app/api/v1/messages/route.ts`, `app/api/v1/reports/route.ts`, `app/api/v1/research/runs/route.ts`, `app/api/v1/research/sources/route.ts`, `app/api/v1/scoring-profiles/route.ts`, `app/api/v1/scoring-profiles/[id]/route.ts`, `app/api/v1/search-schedules/route.ts`, `app/api/v1/smtp/route.ts`, `app/api/v1/social/signals/route.ts`, `app/api/v1/social/signals/discover/route.ts`, `app/api/v1/social/signals/[id]/route.ts`, `app/api/v1/social/signals/[id]/convert/route.ts`, `app/api/v1/team/members/route.ts`, `app/api/v1/real-estate/route.ts`, `app/api/v1/software-outreach/route.ts`
- Lib: `lib/social/signals.ts` (capacity-locked conversion)
- Docs: `docs/IMPLEMENTATION_PROGRESS.md`, `docs/NEXT_TASK.md`, `docs/MASTER_IMPLEMENTATION_PLAN.md`, `docs/PRODUCTION_READINESS_REPORT.md`, this file

### Database migrations

None added or applied. Plan limits reuse the existing `Plan.limits` JSON and active `Subscription` rows; no schema change required.

### Tests added

`lib/api-guard.test.ts` — 27 tests: guard permission/module/status matrix, super-admin bypass scope, cross-tenant 404 denial, AI-mode/pause enforcement, plan-limit parsing + rejection (fake client), and a route-coverage test proving every non-public API route references a guard (allowlist documented in the test).

### Test and build results

| Command | Result |
|---|---|
| `npm run type-check` | Passed |
| `npm test` | Passed — 5 files, 38 tests |
| `npm run build` | Passed — compiled successfully, 51/51 static pages (run twice: before and after the middleware allowlist change) |
| Live probes (localhost:3001, unauthenticated) | `/api/v1/leads` → 307 sign-in redirect; cron GET without secret → 401; bounce POST without secret → 401 `UNAUTHORIZED`; `/api/health` → 200 |

### Remaining blockers / deferred

- Orchestrator/research lead creation (`lib/ai/research.ts`) does not yet enforce `maxLeads`; it is reworked under Master Phase 3 (provenance) where origin-aware capacity checks belong.
- Global `INGEST_API_KEY` token path can still target any tenant by `X-Tenant-Id` header (the token itself is the authorization, as designed); per-tenant ingest tokens are a Phase 5/6 hardening candidate.
- The activity feed remains readable by all workspace roles by design (it powers in-app notifications); the full audit log now requires `audit:read`.
- ESLint still unconfigured (Phase 1 note stands).

### Security considerations

- No production data modified, no external communications sent, no deployment performed. Plan-limit failures return `403 PLAN_LIMIT` before insert; lock contention returns `409`.
- Bounce rejections and existing admin actions continue to write audit records.
- Secret comparisons are constant-time and fail closed when env secrets are unset/short.

### Cost impact

None. No paid services or provider calls.

### Rollback

Revert the listed route/lib/middleware changes and remove `lib/api-guard.ts`, `lib/plan-limits.ts`, `lib/api-guard.test.ts`. No schema or data rollback required. Note: reverting the bounce/cron/middleware changes re-opens the unauthenticated suppression-poisoning and fail-open cron issues.

---

## Master Phase 3 — Real versus mock separation

**Date:** 2026-12-12
**Status:** Complete. The migration was subsequently **applied** to TiDB (`ai_lead_gen`) on 2026-12-12 under the user's explicit all-actions permission ("you have permisstion for all action"), before the Phase 4 production deployment. `prisma migrate status` now reports the schema up to date.

### Scope

Explicit lead origin + verification tracking; production discovery never invents businesses/contacts; synthetic data restricted to explicit demo mode; mock/unknown leads excluded from automated outreach; dashboards separate real/mock/simulated/failed.

### Root causes found

1. **LLM-invented leads entered production.** When live discovery returned zero candidates, `executeResearchRun` prompted the model for "realistic candidate companies" with emails/phones. A real model inventing them recorded `mock: false` (only the mock-engine fallback set `mock: true`), so invented leads were indistinguishable from live ones downstream.
2. **No provenance model.** `Lead` had only `verified`/`emailVerified`/`phoneVerified` booleans; origin existed only inside free-text `LeadSource.attribution` JSON (`live`/`mock` flags inconsistently set).
3. **Orchestrator outreach had no provenance gate** — any qualified lead with an email (including invented ones) received automated drafts.

### Changes implemented

- New `lib/lead-provenance.ts`: `DATA_ORIGINS` (`live_source|manual|csv_import|inbound_enquiry|webhook|mock_demo|unknown`), `VERIFICATION_STATUSES` (`unverified|verified|invalid|needs_review`), `isAutomationOutreachEligible`, `automationOutreachWhere` Prisma fragment, `syntheticDiscoveryAllowed` (requires run opt-in `criteria.syntheticDemo === true` AND env `ALLOW_SYNTHETIC_DISCOVERY=true`), `deriveResearchVerification` (live + verifier-confirmed channel required; API return alone is not verification), `originForResearch`.
- Schema (additive): `Lead.dataOrigin` (default `unknown`), `Lead.verificationStatus` (default `unverified`), index `(tenantId, dataOrigin)`. Migration `20261212120000_lead_provenance` with evidence-only backfill: research attributions with `"live":true` → `live_source`; `"mock":true` → `mock_demo`; `social_signal` sources → `live_source`; `verified` flag (or live + verifier channel) → `verified`. LLM-invented historical records (`live:false, mock:false`) remain `unknown` and are excluded from automated outreach — never silently reclassified as genuine.
- `lib/ai/research.ts`: live-first flow unchanged; when live returns nothing, production now returns an honest empty result with an explanatory run error (connect a data source / add manually) instead of inventing candidates. Synthetic generation only under the dual opt-in, clearly worded as fictional demo data, tagged `mock_demo`. Lead creation is capacity-locked (`maxLeads`, completing the Phase 2 deferral) and stamps origin/verification on `Lead`, `LeadSource` attribution, activity payload, and audit metadata.
- `lib/ai/orchestrator.ts`: outreach + meetings stages filter `...automationOutreachWhere` and re-check `isAutomationOutreachEligible` per lead.
- Creation sites tagged: manual POST (`manual`), CSV import (`csv_import`), token ingest new leads (`webhook`), social-signal conversion (`live_source`, or `manual` for manually entered signals), Meta/LinkedIn lead forms (`inbound_enquiry` + `verified`, capacity-locked; existing-lead updates also set `verified`). Lead PATCH marks changed email/phone as `needs_review` (re-verification required) and 404s cleanly for foreign ids.
- Reporting: `/api/v1/reports` adds `leadsByOrigin` + `leadsByVerification`; Reports page adds "Leads by Data Origin" and "Leads by Verification" cards; leads list API accepts `dataOrigin` / `verificationStatus` filters.

### Files modified

- New: `lib/lead-provenance.ts`, `lib/lead-provenance.test.ts`, `prisma/migrations/20261212120000_lead_provenance/migration.sql`
- Schema: `prisma/schema.prisma` (Lead fields + index)
- Lib: `lib/ai/research.ts`, `lib/ai/orchestrator.ts`, `lib/social/signals.ts`, `lib/social/lead-forms.ts`
- Routes: `app/api/v1/leads/route.ts`, `app/api/v1/leads/import/route.ts`, `app/api/v1/leads/ingest/route.ts`, `app/api/v1/leads/[id]/route.ts`, `app/api/v1/reports/route.ts`
- UI: `app/(app)/reports/page.tsx`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

Added `20261212120000_lead_provenance` (additive ALTER + index + evidence-only UPDATE backfill). **Not applied** — `prisma migrate status` confirms it is the only pending migration against the TiDB `ai_lead_gen` database. Applying it is a production-data change requiring explicit approval, bundled with the next approved deployment.

### Tests added

`lib/lead-provenance.test.ts` — 12 tests: eligibility matrix (mock/unknown/invalid/needs-review excluded; genuine origins allowed), Prisma fragment shape, synthetic-gate matrix (both opt-ins required), research origin/verification derivation.

### Test and build results

| Command | Result |
|---|---|
| `npx prisma validate` | Passed |
| `npm run type-check` | Passed |
| `npm test` | Passed — 6 files, 50 tests |
| `npm run build` | Passed — compiled successfully, 51/51 static pages |
| `npx prisma migrate status` | 13 migrations; only `20261212120000_lead_provenance` pending (not applied, by design) |

Authenticated runtime smoke was initially pending the migration; after application (same day, explicit permission), local login smoke passed for both the company account and super admin (leads/reports/company-profile APIs 200), and the local server was restarted successfully.

### Remaining blockers

- ~~Migration approval~~ **Resolved 2026-12-12:** applied to TiDB under explicit user permission; authenticated local smoke then passed (company + super-admin logins, leads/reports/profile APIs all 200), and the Phase 4 build was deployed to production (see Phase 4 report).
- Mock-engine *text* fallback (qualification/email prose) still exists for provider outages and remains labelled `mock: true` in metadata; it no longer creates factual lead records. Fail-closed provider policy for text generation is a Phase 14 item.

### Security considerations

- Invented-contact creation path removed from production flow; synthetic records are origin-tagged and outreach-excluded.
- No production data modified; migration not applied; no external sends.

### Cost impact

None. Demo-mode AI generation, when explicitly enabled, incurs normal provider usage.

### Rollback

Revert the listed code changes and delete `lib/lead-provenance.ts` (+ test). If the migration has been applied by then, the added columns/index are harmless to leave; dropping them is optional and non-urgent.

---

## Master Phase 4 — Medhavya product and service catalogue

**Date:** 2026-12-12
**Status:** Complete and deployed to production.

### Scope

Typed, owner-editable offer catalogue on the existing `CompanyProfile.products/services` machinery; Medhavya starter catalogue as tenant data (setup script), with no invented demo URLs, prices, or capability claims; matching uses only active offerings.

### Root causes / gaps found

1. Offer JSON shape was informal (`{name, description, keywords?, priceHint?}`); no industry/target/problem/features/price/URL/billing fields, no validation on save, and `loadOffers` ignored any active/inactive concept.
2. No Medhavya catalogue existed as data; nothing in core code referenced Medhavya offerings.

### Changes implemented

- New `lib/offers-catalogue.ts`: `CatalogueOffer` (name, description, industry, targetCustomer, problemSolved, features, keywords, demoUrl, screenshots, videoDemoUrl, startingPrice, currency, billingModel, monthlySubscription, serviceScope, proposalTemplate, legacy priceHint, active), `normalizeOffer`/`normalizeCatalogue` (trim/cap/dedupe, http(s)-only URLs, finite non-negative prices, invalid values dropped — never fabricated), `activeOffers`, idempotent `mergeCatalogue` (owner entries win), and `MEDHAVYA_CATALOGUE_SEED` with the 15 master-list offerings (descriptions/scopes only; all prices/URLs/screenshots intentionally absent).
- `lib/ai/matching.ts`: `loadOffers` normalizes through the catalogue normalizer, skips inactive offerings, and exposes industry/targetCustomer/problemSolved/features; token scoring now includes features/problem/target text and an industry equality hit.
- `app/api/v1/company-profile/route.ts`: PUT normalizes products/services before save.
- Company UI (`app/(app)/company/page.tsx`): shared Products/Services editor with all catalogue fields (industry, target customer, problem solved, features, demo/video URLs, starting price, currency, billing model, screenshots, service scope, proposal template notes, Active toggle, Monthly subscription toggle).
- `scripts/setup-medhavya-catalogue.js` (+ `npm run catalogue:medhavya`): dry-run by default (prints catalogue, contacts no DB); `--execute --tenant-slug=<slug>|--tenant-id=<id>` merges idempotently; refuses the platform tenant and refuses to guess the tenant.

### Files modified

- New: `lib/offers-catalogue.ts`, `lib/offers-catalogue.test.ts`, `scripts/setup-medhavya-catalogue.js`
- Lib: `lib/ai/matching.ts`
- Routes/UI: `app/api/v1/company-profile/route.ts`, `app/(app)/company/page.tsx`, `package.json`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

None. Catalogue remains in existing JSON columns.

### Tests added

`lib/offers-catalogue.test.ts` — 9 tests: normalization (URL/price safety, dedupe, inactive preserved), seed integrity (15 items, zero invented prices/URLs), merge idempotency + owner-wins, matching integration (inactive excluded, feature keywords score).

### Test and build results

| Check | Result |
|---|---|
| Setup script dry run | Passed — lists 15 offerings, no DB contact |
| `npm run type-check` | Passed |
| `npm test` | Passed — 7 files, 59 tests |
| `npm run build` | Passed — compiled successfully |
| `prisma migrate deploy` (Phase 3 migration) | Applied to TiDB `ai_lead_gen` under explicit user permission; status up to date |
| Catalogue setup `--execute` | Medhavya tenant (`https-medhavya-com`): 15 offerings added, 0 existing overwritten |
| Local authenticated smoke (company + super admin) | Logins 200; leads/reports/profile APIs 200; profile shows products=15 |
| Production deployment | Vercel `dpl_2fSngCiu6sErEog3R6osjxixV74N` Ready, aliased to https://ai-lead-generation-lac.vercel.app |
| Live authenticated smoke | Login 200; `/api/v1/leads` 200; company profile shows products=15 on live |

### Remaining blockers

- Owner still needs to fill demo URLs/prices/screenshots/proposal templates per offering in Company settings (intentionally not invented).
- Catalogue script seed and `MEDHAVYA_CATALOGUE_SEED` in `lib/offers-catalogue.ts` are parallel copies (script is dependency-free JS); keep them in sync when editing offerings.

### Security considerations

- Credentials supplied by the user were used only for ephemeral login smoke tests and were not written to code, docs, or logs; cookie jars were deleted after use.
- Catalogue writes go through the existing tenant-scoped, `settings:write`-guarded profile endpoint; the setup script refuses the platform tenant.

### Cost impact

None.

### Rollback

Redeploy the previous Vercel deployment (`dpl_8pJJnAN2Xi6vLTtvVvpS9eQ` era) or revert the listed files. Catalogue data in the Medhavya tenant can be cleared by the owner in Company settings; the Phase 3 columns are additive and safe to leave.

---

## Master Phase 5 — Genuine lead and opportunity discovery

**Date:** 2026-12-12
**Status:** Complete and deployed to production.

### Scope

Discovery-type taxonomy with fail-closed per-type sourcing (permitted configured sources only), per-lead discovery provenance (provider, source URL, observed vs inferred requirements, evidence, recommended product, confidence, verification date), explicit-facts-only budgets/deadlines, existing dedupe/limits retained.

### Root causes / gaps found

1. Research runs had no discovery-type concept; every run used the same Places + intent + synthetic flow.
2. Candidate source facts (provider, URL, published date) were partially buried in `LeadSource.attribution`; observed source text and inferred website signals were concatenated into one `requirement` string.
3. Intent-source candidates (X/YouTube/Reddit) discarded their publication timestamps.
4. No honest path existed for types without a permitted configured source (e.g. government tenders) — the old flow would have invented candidates.

### Changes implemented

- New `lib/ai/discovery-types.ts`: `DISCOVERY_TYPES` (potential_businesses, project_requirements, outsourcing_partnerships, govt_procurement, inbound_enquiries, manual_imported, unknown), strict/lenient parsers, `researchTypeBlocker` (govt = no official tender source configured; inbound/manual are not research-run types), `effectiveDiscoveryType` (only intent posts count as project requirements; directory businesses stay potential businesses), `deriveObservedInferred`, `parseExplicitDate`, `explicitBudget`/`explicitDeadline` (live payloads only, never synthetic), `confidenceScore`.
- Schema (additive, migration `20261212130000_discovery_provenance`, **applied** to TiDB): `Lead.discoveryType/sourceProvider/sourceUrl/sourcePublishedAt/deadline/budget/observedRequirement/inferredRequirement/evidence/recommendedProduct/confidenceScore/lastVerifiedAt` + index; `ResearchRun.discoveryType`. Backfill is evidence-only (from Phase 3 `dataOrigin` + research attribution JSON).
- `lib/ai/discovery.ts`: candidates carry explicit `publishedAt` (X `created_at`, YouTube `publishedAt`, Reddit `created_utc`) and optional explicit `budget`/`deadline` fields (no current provider populates them — they remain null rather than inferred).
- `lib/ai/research.ts`: type blocker short-circuits to an honest empty/error run; each created lead stamps effective type, provider, source URL, published date, explicit-only budget/deadline, observed vs inferred requirements, evidence JSON, catalogue-derived `recommendedProduct` (deterministic `matchOffers` top hit), confidence score, and `lastVerifiedAt` when verified. Audit/activity/attribution carry the type.
- Research runs API validates `discoveryType` (400 on unknown) and stores it on the run + criteria; orchestrator discover stage stamps `potential_businesses`. Manual/CSV → `manual_imported`, ingest + lead forms → `inbound_enquiries`, social conversion → `potential_businesses`/`manual_imported`.
- Research UI: discovery-type selector (incl. government procurement, which returns the honest not-configured error); stale "mock candidates" toast copy corrected. Leads list filters by `discoveryType`.

### Files modified

- New: `lib/ai/discovery-types.ts`, `lib/ai/discovery-types.test.ts`, `prisma/migrations/20261212130000_discovery_provenance/migration.sql`
- Lib: `lib/ai/research.ts`, `lib/ai/discovery.ts`, `lib/ai/orchestrator.ts`, `lib/social/signals.ts`, `lib/social/lead-forms.ts`
- Routes: `app/api/v1/research/runs/route.ts`, `app/api/v1/leads/route.ts`, `app/api/v1/leads/import/route.ts`, `app/api/v1/leads/ingest/route.ts`
- UI: `app/(app)/research/page.tsx`
- Schema: `prisma/schema.prisma`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

`20261212130000_discovery_provenance` — applied to TiDB under the user's standing permission. Additive columns/index only.

### Tests added

`lib/ai/discovery-types.test.ts` — 12 tests: parsing, fail-closed blockers, effective-type labelling, observed/inferred separation, explicit-date/budget rules, confidence clamping.

### Test and build results

| Check | Result |
|---|---|
| `npx prisma validate` | Passed |
| `npm run type-check` | Passed (after fixing one inference error in runs route) |
| `npm test` | Passed — 8 files, 71 tests |
| `npm run build` | Passed — compiled successfully |
| Migration | Applied; status up to date |
| Local authenticated smoke | Login 200; leads 200; invalid `discoveryType` → 400 `VALIDATION_ERROR` (no run created). An accidentally well-formed probe run also demonstrated fail-closed live behaviour: Google Places HTTP 403 surfaced honestly, **0 leads created, nothing invented** |
| Production deployment | Vercel `dpl_9QKRmj6nSim6XEWQHwUUJyeAHntV` Ready, aliased to live URL; `/api/health` 200 |

### Remaining blockers

- Government procurement and structured project-requirement budgets/deadlines need an authorized tender/project source connection (official API + credentials) — types exist and fail closed until then.
- Platform Google Places key currently returns HTTP 403 (Places API (New) not enabled on that project) — owner action in Google Cloud console; discovery surfaces this honestly instead of inventing leads.
- Intent-source candidates that fail relevance/email gates create 0 leads (by design); their raw signals remain available via social-signals flows.

### Security considerations

- No scraping or unauthorized sources added; discovery remains official-API + first-party only.
- Smoke probes were read-only/validation-only apart from one audited empty research run in the Medhavya tenant (0 created).

### Cost impact

None (no new providers).

### Rollback

Redeploy `dpl_2fSngCiu6sErEog3R6osjxixV74N` (Phase 4) or revert listed files. Added columns are additive and safe to leave.

---

## Master Phase 6 — Email and approval enforcement

**Date:** 2026-12-12
**Status:** Complete and deployed to production.

### Scope

Dispatch-time enforcement of verified-prospect provenance, suppression, recipient validation; approval bound to exact content (hash) with reapproval after edits; no simulated fallback in production (configuration-required instead); honest delivery states (queued → provider_accepted → delivered/bounced/failed); 10/day pilot cap; atomic idempotent claim.

### Root causes found

1. **Simulated fallback.** With no provider configured — or when Resend failed — `sendEmail` recorded a "simulated" send; provider failures could masquerade as local sims, and there was no configuration-required state.
2. **"Sent" overstated delivery.** Provider acceptance (SMTP/Resend returning success) was recorded as terminal `sent`; the Resend webhook never reconciled delivered/bounced events (it looked up internal IDs, which Resend never sends, and skipped anything already `sent`).
3. **Approval not bound to content.** `PATCH /emails/[id]` kept `approved` status after editing subject/body/recipient/attachments.
4. **No daily cap; double-send race.** Two concurrent sends could both pass the status check and dispatch twice. The only limit was a 100/hour route rate limit.
5. **Generation ignored suppression** for manual drafts (orchestrator checked, manual generation did not).

### Changes implemented

- New `lib/email-policy.ts`: `emailContentHash` (recipient/subject/body/attachments, stable stringify), `getDailyEmailCap` (`EMAIL_DAILY_CAP_PER_TENANT`, default pilot 10, 0 blocks all), `simulatedEmailAllowed` (`ALLOW_SIMULATED_EMAIL=true` only), `startOfUtcDay`.
- `lib/ai/email.ts`:
  - Generation: suppression check (throws); automated (`actorType:"ai"`) generation requires provenance-eligible lead.
  - Approval (`decideApproval`): stores `meta.contentHash` on approve, clears it on reject.
  - Dispatch (`sendEmail` rewritten): terminal-state idempotency (`sent`/`provider_accepted`/`delivered`/`simulated` return existing result); recipient format validation; provenance re-check for linked leads (`email.blocked_unverified` audit); hash verification — mismatch reverts to `pending_review`, clears approval, creates a fresh approval item, audits `email.approval_invalidated`; legacy approvals bind on first dispatch; suppression re-checked; **atomic claim** under the per-tenant capacity lock (daily-cap count inside the lock, `updateMany` approved/failed → sending, `sendAttempts` incremented) so concurrent sends cannot double-dispatch or overshoot the cap.
  - Provider chain company SMTP → system SMTP (only when configured) → Resend (provider message id captured). Hard bounce → `bounced` (+ suppression via existing tracking). Acceptance → **`provider_accepted`** (never "delivered"). No provider configured → stays `approved` (queued) with `configurationRequired: true`. Demo mode only (`ALLOW_SIMULATED_EMAIL`) → `simulated`, clearly labelled. Configured-but-failing providers → `failed` with recorded errors (retryable via re-send from `failed`).
- `PATCH /api/v1/emails/[id]`: sent/accepted/delivered/simulated/sending are uneditable (409); content edits on approved messages invalidate approval → `pending_review`, approval fields cleared, hash dropped, new approval item, audited.
- Resend webhook: resolves messages by internal id **or** stored `providerMessageId`; `delivered` events set status `delivered` (+activity/audit), `bounced`/`complaint` set `bounced` and create suppression entries, `failed` sets `failed`. Delivered is never set from acceptance alone.
- UI/admin: Emails filters gain `provider_accepted`/`delivered`/`failed`; admin company email counts include accepted/delivered states.

### Files modified

- New: `lib/email-policy.ts`, `lib/email-policy.test.ts`
- Lib: `lib/ai/email.ts`
- Routes: `app/api/v1/emails/[id]/route.ts`, `app/api/webhooks/resend/route.ts`, `app/api/v1/admin/companies/route.ts`, `app/api/v1/admin/companies/[id]/route.ts`
- UI: `app/(app)/emails/page.tsx`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

None. New states ride the existing free-text `Message.status` + `meta` JSON.

### Tests added

`lib/email-policy.test.ts` — 9 tests: hash stability/sensitivity (recipient case, key order), cap parsing (default 10, explicit, 0, junk), simulated gate, UTC day start.

### Test and build results

| Check | Result |
|---|---|
| `npm run type-check` | Passed |
| `npm test` | Passed — 9 files, 80 tests |
| `npm run build` | Passed (after stopping the local server that held the Prisma DLL) |
| Local smoke | Login 200; `GET /api/v1/emails` 200; send of bogus id → 400 (no send attempted, no external mail) |
| Production deployment | Vercel `dpl_vHuqKzkzq7GWkzMxDRjPHDXZVzWx` Ready, aliased to live URL; `/api/health` 200 |

### Remaining blockers / notes

- No real outreach was sent during verification (by design). End-to-end provider acceptance/delivery confirmation requires a configured mailbox + an approved test recipient — owner action.
- Unsubscribe capture exists via suppression (bounce/complaint events); full inbound unsubscribe/reply classification lands in Phase 10.
- Legacy already-approved messages bind their content hash at first dispatch (documented compromise); edits after that are caught by reapproval.
- Daily cap uses UTC day boundaries.

### Security considerations

- Dispatch re-authorizes provenance + suppression + approval hash server-side; send route permission checks from Phase 2 remain.
- No simulated results can be produced in production unless the platform env explicitly enables demo mode.

### Cost impact

None.

### Rollback

Redeploy `dpl_9QKRmj6nSim6XEWQHwUUJyeAHntV` (Phase 5) or revert listed files. Messages in `sending`/`provider_accepted` states remain valid free-text statuses under old code (old code treats non-approved as unsendable), so no data repair is needed.

---

## Master Phase 7 — Scheduler and queue reliability

**Date:** 2026-12-12
**Status:** Complete and deployed to production.

### Scope

Job leases with heartbeat, execution timeouts, stale-job recovery, dead-letter state with authorized replay, per-tenant execution gates (status/pause/AI switch/enforced budget) and per-tenant drain caps, queue observability, hosting-compatible authenticated cron (GET+POST), optional local worker.

### Root causes found

1. **No leases.** A worker dying mid-handler left jobs in `running` forever; drains only looked at `pending`.
2. **No timeout.** A hung handler blocked the drain loop indefinitely.
3. **Terminal failure conflated.** Exhausted jobs were marked plain `failed`, indistinguishable from a first failure; the jobs PATCH endpoint allowed forging any status/attempts.
4. **No tenant gates/fairness in drain.** Suspended/paused/budget-exceeded tenants' AI jobs were claimed and executed; one tenant could consume a whole drain batch.
5. **Scheduling reality.** `vercel.json` runs daily (`0 0 * * *` UTC) — correct for the current plan; Vercel Cron invokes GET, which the endpoint now supports (Phase 2).

### Changes implemented

- Migration `20261212140000_job_leases` (applied): `AutomationJob.leaseExpiresAt/heartbeatAt/startedAt/finishedAt`.
- `lib/jobs/queue-policy.ts` (pure, tested): backoff (exp, 60m cap), `nextStatusAfterFailure` → `pending|dead_letter`, `isLeaseExpired` (null lease = stale, covers legacy rows), `canReplay`, env parsers (`JOB_LEASE_MS` default 120s, `JOB_TIMEOUT_MS` default 600s).
- `lib/jobs/worker.ts`: claim sets lease+startedAt; heartbeat renews during execution; `Promise.race` timeout converts hangs into the failure path; `recoverStaleJobs` at drain start (expired → pending, or dead_letter when attempts exhausted); exhausted failures → `dead_letter` (with `failed` count kept for compatibility); per-tenant claim cap (`perTenantLimit`, default 5/drain); tenant gate cache (missing/suspended tenant, paused/manual/AI-off for AI job types, enforced-budget check via `checkBudget`) skips without consuming attempts; `email.send` jobs treat config-required/cap/approval-invalidated/in-progress outcomes as processed (message state carries truth).
- Jobs API: `GET /api/v1/jobs?summary=1` → tenant-scoped counts (pending/running/completed/failed/dead_letter/cancelled), total, lastRunAt, nextRunAt. `PATCH /api/v1/jobs/[id]` restricted to replay (failed/dead_letter → pending, attempts reset, audited `job.replayed`) and cancel (pending → cancelled, audited); forged statuses/attempts rejected (Zod enum + transition guards, 409 on invalid transitions). UI retry now covers dead-letter; failed card includes dead-letter.
- `scripts/worker-local.js`: optional local loop calling the authenticated cron endpoint (secret from env/.env, never printed); header documents the Windows Task Scheduler example.
- Cron schedule remains daily in `vercel.json` — sub-daily frequencies require a plan upgrade (owner decision) or the local worker/external scheduler hitting the same authenticated endpoint; documented rather than blindly changed.

### Files modified

- New: `lib/jobs/queue-policy.ts`, `lib/jobs/queue-policy.test.ts`, `prisma/migrations/20261212140000_job_leases/migration.sql`, `scripts/worker-local.js`
- Lib: `lib/jobs/worker.ts`
- Routes: `app/api/v1/jobs/route.ts`, `app/api/v1/jobs/[id]/route.ts`
- UI: `app/(app)/jobs/page.tsx`
- Schema: `prisma/schema.prisma`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

`20261212140000_job_leases` — applied to TiDB under standing permission. Additive.

### Tests added

`lib/jobs/queue-policy.test.ts` — 6 tests: backoff curve/cap, dead-letter transition, lease expiry (incl. null legacy), replay eligibility, env parsing.

### Test and build results

| Check | Result |
|---|---|
| `npm run type-check` | Passed (after Prisma client regeneration) |
| `npm test` | Passed — 10 files, 86 tests |
| `npm run build` | Passed — compiled successfully |
| Migration | Applied; up to date |
| Local smoke | Login 200; `GET /api/v1/jobs?summary=1` 200 with zeroed counts; replay of bogus id → 404 |
| Production deployment | Vercel `dpl_VKeqwBdzvgBZ7AG8kzBW73t3TrF2` Ready, aliased to live; `/api/health` 200 |

### Remaining blockers / notes

- Cron cadence is plan-bound (daily). Higher frequency needs a Vercel plan upgrade or the local worker/external scheduler — owner decision, documented in `scripts/worker-local.js`.
- Job timeout uses `Promise.race`; the underlying handler may still finish in the background (handlers are idempotent-ish: research runs guard by run status, sends are claim-guarded). True cancellation would require AbortSignal plumbing through orchestrator/research (future work).
- Legacy `failed` jobs replay through the same authorized endpoint.

### Security considerations

- Replay/cancel require `settings:write` (Phase 2 guard retained) and are tenant-scoped + audited; forged terminal states are rejected.
- Cron remains fail-closed secret-authenticated.

### Cost impact

None.

### Rollback

Redeploy `dpl_vHuqKzkzq7GWkzMxDRjPHDXZVzWx` (Phase 6) or revert listed files. Lease columns are additive; `dead_letter` is a free-text status old code displays harmlessly.

---

## Master Phase 8 — Controlled Medhavya pilot

**Date:** 2026-12-12/13
**Status:** Complete and deployed to production.

### Scope

Feature-flagged pilot configuration (tenant data + platform env switch), pilot categories, daily targets enforced as limits (30 prospects / 15 qualified / 10 drafts / 10 communications), dry-run workflow (discovery → qualification → draft preparation with all outward actions suppressed).

### Changes implemented

- New `lib/pilot.ts`: `resolvePilotConfig(profile, env)` — enabled only when `targetMarket.pilot.enabled === true` AND `PILOT_ENABLED=true`; `dryRun` defaults true; default categories (Business website development, Real Estate CRM, Document AI, IT outsourcing, AI automation) and targets (30/15/10/10); `remainingCapacity` helper. Pure + unit-tested (6 tests in `lib/pilot.test.ts`).
- Orchestrator: pilot caps applied per stage (prospects counted from today's live-sourced leads, qualified from today's qualification results, drafts from today's AI messages); `dryRun` option (explicit or pilot-default) suppresses email sends, meeting creation, and follow-up completion while counting would-be actions; step details and summary state dry-run plainly; audit metadata records `dryRun`/`pilotEnabled`; `WorkflowResult.dryRun` returned on all paths.
- Email dispatch: pilot communications target (when pilot enabled) overrides the env daily cap.
- Agent run API accepts `{ dryRun: true }`.
- `scripts/setup-medhavya-pilot.js`: dry-run default; `--execute --tenant-slug=…` merges `targetMarket.pilot` preserving other keys. Executed for the Medhavya tenant (`https-medhavya-com`).
- Production env `PILOT_ENABLED=true` set via Vercel CLI; pilot therefore active for Medhavya in **dry-run** mode (no sends/meetings/follow-up completions) until the owner flips `dryRun` in tenant config. Phase 6 approval gates remain regardless.

### Files modified

- New: `lib/pilot.ts`, `lib/pilot.test.ts`, `scripts/setup-medhavya-pilot.js`
- Lib: `lib/ai/orchestrator.ts`, `lib/ai/email.ts`
- Routes: `app/api/v1/agent/run/route.ts`
- Docs: this file, `IMPLEMENTATION_PROGRESS.md`, `NEXT_TASK.md`, `MASTER_IMPLEMENTATION_PLAN.md`

### Database migrations

None (config in existing JSON).

### Test and build results

| Check | Result |
|---|---|
| Setup script dry run | Passed |
| `npm run type-check` | Passed |
| `npm test` | Passed — 11 files, 91 tests |
| `npm run build` | Passed — compiled successfully |
| Local dry-run smoke (pilot env on) | Login 200; `POST /api/v1/agent/run {dryRun:true}` → 200, `dryRun=true`, sent=0, meetings=0, discovery fail-closed (Places 403, 0 created) |
| Production deployment | Vercel `dpl_G1H5WQ7mFhdHSB5X9BPvjoZDWy8v` Ready (completed during a client-side interruption; verified via `vercel inspect`), aliased to live; pilot env `PILOT_ENABLED=true` set in Production |

### Remaining blockers / notes

- Pilot targets/limits are real but discovery currently yields 0 until the platform Google Places key is fixed (owner action, Phase 5 note).
- Flipping `dryRun:false` for live pilot sends remains an owner config decision; approval queue + daily caps still apply.

### Security considerations

- Dual-flag activation prevents accidental pilot enforcement; dry-run default prevents customer-facing sends.
- No external communications were made during verification.

### Cost impact

None beyond normal (fail-closed) discovery attempts.

### Rollback

Redeploy `dpl_VKeqwBdzvgBZ7AG8kzBW73t3TrF2` (Phase 7), or set `PILOT_ENABLED=false` in Vercel env / `enabled:false` in tenant config to disable pilot behaviour instantly.

---

## Subscription programme (additional requirement, integrated 2026-12-13)

Multi-tenant subscription, pricing and entitlement management (Tasks 1–11 of the
additional requirement) is integrated into `docs/MASTER_IMPLEMENTATION_PLAN.md`
as internal Phases S1–S6, executed immediately after Master Phase 8 and before
Master Phases 9–14 resume.

### S1 — Audit (complete)
Inspected pricing page, registration/onboarding, schema/seed/migrations, company & Super Admin surfaces, payments/gateway, RBAC/module entitlements, middleware, AI budgets, cron/jobs. Key findings (see `docs/SUBSCRIPTION_ARCHITECTURE.md`): catalogue model + DB-driven pricing page + plan-limit engine exist and are correct; **but zero Subscription rows existed, all tenants had `planId=null` (limits therefore never bound), registration assigned "Starter" by name with no subscription row, DB feature copy contradicted enforced limits, and no lifecycle/company-dashboard/payment-webhook existed.**

### S2 — Centralized catalogue (complete)
Schema: `Plan.priceAnnual`, `Plan.supportLevel`; `Subscription.billingCycle`, `entitlementsOverride`; statuses +`EXPIRED`/`SUSPENDED` (migration `20261213120000_subscription_catalogue`, applied). `planPayload` accepts annual/support. `scripts/setup-plans.js` synced all four plans incl. corrected feature copy and `maxWorkspaces` (Free 1 / Starter 3). Quota semantics documented in `docs/PLAN_FEATURE_MATRIX.md`. Pricing page (already DB-driven) verified showing ₹1,499/₹4,999 and corrected lead counts.

### S3 — Registration & lifecycle (complete)
Registration now resolves slug `free`, sets `Tenant.planId`, and creates a perpetual ACTIVE subscription in the same transaction; workspace capacity checked for existing users. `lib/subscription-policy.ts`: free/internal never time-expire; paid TRIALING/ACTIVE/PAST_DUE block after period end; CANCELED honours cancel-at-period-end; SUSPENDED/PAUSED always block. Cron expiry pass marks elapsed paid subscriptions `EXPIRED` (audited, data retained). Backfill script created Free perpetual subscriptions for all 3 existing tenants (no silent downgrades — existing planIds honoured by the script logic).

### S4 — Enforcement completion (complete)
`authorizeTenant` subscription gate (automatic on write-type permissions; reads retained) + orchestrator paused when blocked. `plan-limits` extended: `maxDocuments` (knowledge POST locked), `maxWorkspaces` helper, `emailDaily`/`aiTokensMonthly`/`aiRequestsMonthly` parsing + override merge from `entitlementsOverride`. Email cap precedence: pilot → plan `emailDaily` → env. `checkBudget` falls back to plan AI quotas when no budget row exists. Full path matrix in `docs/ENTITLEMENT_ENFORCEMENT_REPORT.md`.

### S5 — Dashboards & internal Enterprise (complete)
Admin: subscriptions page (assign/upgrade/downgrade, renew, status) over the extended subscriptions API (all audited); plans page gained annual price + support level. Company: `/settings/subscription` dashboard backed by `GET /api/v1/subscriptions/me` (plan, lifecycle, usage-vs-limit bars, billing history, available plans, write-blocked notice). Medhavya internal Enterprise assigned as data (`scripts/setup-medhavya-internal.js`): unlimited catalogue limits, ₹0 by assignment, renewal-exempt via override — no code bypasses.

### S6 — Payments, tests, docs (complete)
`lib/billing.ts` shared assignment/renewal logic (admin subscriptions, manual payments, webhook). New `POST /api/webhooks/payments`: Razorpay/Stripe HMAC verification (fail-closed), idempotent via WebhookEvent + Payment reference, activation only with verified signature + server metadata; bogus-signature probe → 401 live. No checkout creation (no paid services introduced); manual invoice activation remains the supported path. Tests: subscription-policy (9), guard gate additions (4), total suite **104/104**. Docs: `SUBSCRIPTION_ARCHITECTURE.md`, `PLAN_FEATURE_MATRIX.md`, `ENTITLEMENT_ENFORCEMENT_REPORT.md`, `SUBSCRIPTION_TEST_REPORT.md`.

### Verification (2026-12-13)
Type-check ✅ · tests 104/104 ✅ · build ✅ · migration applied ✅ · setup scripts executed (plans/subscriptions/internal) ✅ · local smoke (me endpoint Enterprise/internal, webhook 401, pricing copy) ✅ · production deployment `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ` Ready/aliased, live login + subscriptions/me ✅.

### Rollback
Redeploy `dpl_G1H5WQ7mFhdHSB5X9BPvjoZDWy8v` (Phase 8) or revert listed files. Additive schema (annual price, cycle, override, new enum values) is safe to leave; subscription rows/enforcement are inert under old code paths that don't read them (old `getTenantPlanLimits` behaviour returns via tenant.planId — populated by backfill — so limits would still bind; acceptable).

---

## Master Phase 9 - Campaign and follow-up execution (complete, deployed 2026-12-13)

### Scope delivered
- **Campaign engine (extended, not duplicated):** `lib/campaigns.ts` is the single settings normalizer (product, industries, keywords, countries, daily discovery/communication limits, snapshot limit, schedule hours; `approvalRequired` is forced true). Campaign create/update normalizes settings; activation takes an idempotent audience snapshot into `CampaignLead` (provenance-eligible, emailable, non-terminal leads, score-ordered, capped). Campaign detail API + UI (`/campaigns/[id]`) reports audience-by-status, message counts by status, follow-up counts by status and recent audience leads. List/detail UI expose start/pause; pause is audited.
- **Campaign-driven discovery:** the daily cron creates a `ResearchRun` per active campaign when its schedule is due and its daily discovery budget has room, then enqueues `research.run` (`autoDrain:false`) for the existing worker pipeline. Research links created leads to the campaign (`CampaignLead.status="discovered"`). All provenance, quota, subscription and rate gates are inherited; no bypass.
- **Per-campaign communication caps:** before drafting, the orchestrator computes each active campaign's remaining daily communications from messages created that day for its snapshot leads; campaign-linked leads are skipped once their cap is exhausted. Global pilot/plan caps still apply (most restrictive wins).
- **Follow-up lifecycle (replaces bare "completed"):** `pending` (due) → `draft_generated` → `pending_approval` → `approved` → `sent` → `completed` | `failed` | `canceled`, always with `outcome`. `lib/followups.ts` CAS-claims pending tasks, evaluates stop conditions, and either defers (campaign paused, +1h), cancels with a recorded reason, or drafts via `generateOutreachEmail({purpose:"follow_up", followupTaskId})` through the Phase 6 pending-review/approval pipeline. Reject → canceled `rejected_by_approver`; send → `sent`/`outcome=sent`; bounce → failed; provider delivered webhook → completed `delivered`.
- **Cron/worker fix:** the cron no longer marks follow-ups `running` (which stranded them); it enqueues dispatch jobs and the worker CAS-claims. Both the orchestrator stage and `followup.dispatch` handler use the lifecycle executor (dry-run counts only, never mutates).
- **Stop conditions:** missing lead, manual takeover, won/lost/disqualified/unsubscribed/replied, suppression (unsubscribed or hash-matched reason), missing email, ineligible provenance/verification, campaign paused (defer), campaign cancelled/missing (cancel). All pure decisions covered by tests.
- **UI:** follow-ups page shows lifecycle states/outcomes and links drafts to the Emails approval queue; campaign form captures targeting and limits; campaigns list shows snapshot size and links to a reporting detail page.

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Activation snapshots audience; daily discovery/communication limits enforced; pause halts campaign follow-ups | `snapshotCampaignAudience` + `CampaignLead` unique link; cron daily-budget check; orchestrator per-campaign remaining; paused campaign → follow-up defer. |
| Due follow-ups produce a pending-review draft or recorded skip; never bare completed | `executeFollowupDispatch` CAS + `generateOutreachEmail` (message status `pending_review`); cancel path writes `outcome`. Orchestrator and job handler both use it. Dry-run leaves tasks pending. |
| Completed follow-ups carry an outcome | `outcome` column (migration `20261213130000_campaign_followup_lifecycle`), manual completion defaults `completed_manually`, approval rejection `rejected_by_approver`, send/delivery/bounce outcomes mirrored. |
| Tests cover pure lifecycle/stop conditions; type-check/tests/build pass; no external sends | `lib/campaigns.test.ts` (6), `lib/followups.test.ts` (5); suite 115/115; type-check and production build green; verification used no external sends. |

### Verification (2026-12-13)
`npx prisma generate` ✅ · `npm run type-check` ✅ · `npm test` 14 files / **115 tests** ✅ · `npm run build` ✅ (new `/campaigns/[id]` route emitted) · migration `20261213130000_campaign_followup_lifecycle` applied to TiDB ✅ (additive columns + indexes) · local `next start -p 3001` smoke: `/api/health` 200, `/campaigns` and `/campaigns/{id}` 307 (auth), cron GET without secret 401 ✅ · production deployment `dpl_AC5CryYmbqLfvRVi75rSkVT5pyZ6` Ready/aliased, live health 200, auth redirects and cron 401 verified ✅.

### Constraints / notes
- Hosting cron remains daily (`vercel.json` `"0 0 * * *"`); `scheduleEveryHours` is honoured relative to the last campaign run but finer-than-daily cadence needs a plan upgrade or `scripts/worker-local.js` (documented stop condition).
- Research runs cap each execution at 20 results; campaign daily discovery budgets above that accumulate across runs rather than in one execution.
- Pausing a campaign stops its follow-up drafts/sends; initial outreach drafts for globally qualified leads are governed by the existing orchestrator/pilot gates, not campaign status.
- No external communications were sent during verification.

### Rollback
Redeploy `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ` (subscriptions/Phase 8). The Phase 9 migration is additive (`messageId`, `campaignId`, `outcome` + indexes); old code ignores the columns, so it is safe to leave. Campaign settings live in existing JSON columns (no schema change).

---

## Master Phase 10 - Reply detection and AI analysis (complete, deployed 2026-12-13)

### Scope delivered
- **Inbound webhook:** `POST /api/webhooks/inbound-email` accepts provider/router-forwarded replies with HMAC-SHA256(raw body, `WEBHOOK_SECRET`/`RESEND_WEBHOOK_SECRET`) in `x-webhook-signature`/`x-resend-signature`; fails closed when the secret is missing, rate-limits per IP, validates payloads, checks tenant existence, and is idempotent per provider event id (or a deterministic tenant+content hash). No external message is sent by this path.
- **Detection & matching:** sender address is normalised from `Name <addr>`; the lead is matched by tenant-scoped email first, then by the referenced outbound provider message id (`inReplyTo`) when the sender address differs. Unmatched replies are still stored and surfaced for review.
- **AI analysis with honest fallback:** `lib/replies.ts` classifies intent (interested/question/not_interested/unsubscribe/out_of_office/other), sentiment, urgency, suggested action and human-review need. Deterministic rules run first and quoted history/footers are stripped so original "unsubscribe" links do not trigger false opt-outs. When a real AI provider is configured, `generateText` may refine the result; mock/local output is ignored and the rules result is kept (`source: "rules"`). Unsubscribe handling is never delegated to a model.
- **Stop conditions:** a genuine reply cancels pending/draft/awaiting-approval/approved follow-ups with a recorded outcome (`lead_replied`, `lead_declined`, `unsubscribed`), rejects stale follow-up drafts before send, and sets the lead to `replied` (or `lost` for not-interested, `unsubscribed` for opt-out). Out-of-office replies are recorded without stopping the sequence. Unsubscribe also writes a tenant-scoped suppression entry.
- **Tenant-isolation fix:** `SuppressionEntry.contactHash` was globally unique while the app upserted on `(tenantId, contactHash)` with ignored type errors, so suppression writes silently failed and the same prospect could not be suppressed differently per workspace. Migration `20261213140000_reply_detection` replaces it with a composite unique plus a `Message(tenantId, direction)` index, and both bounce paths now upsert correctly (verified with a rolled-back composite upsert probe).
- **Surfaces:** `GET /api/v1/replies` (permission-guarded, intent/matched filters, stats) and `/emails/replies` inbox UI with classification, urgency, suggested action, unmatched senders and lead links; sidebar entry; outbound Emails list now excludes inbound rows; lead status options include `replied`/`unsubscribed`.

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Replies detected and linked to the right lead/tenant | Webhook requires tenant + signed body; email then `inReplyTo` matching; unmatched stored. |
| AI analysis is real, not fabricated | Rules always available; AI refinement only when provider output is non-mock; `source` records `ai` vs `rules`; prompt treats content as untrusted and validates JSON fields. |
| Replies stop automated sequences with recorded reasons | Follow-ups canceled with outcomes; stale drafts rejected; lead status changed; activities + audit written. |
| Unsubscribe is suppressed tenant-safely | Composite unique migration applied; `upsert` verified at runtime; activity/audit recorded. |
| Tests/type-check/build pass; no external sends | `lib/replies.test.ts` (11 tests; quoted-footer, intent priority, address parsing, idempotency key, HTML strip); suite 126/126; type-check/build green. |

### Verification (2026-12-13)
`npm run type-check` ✅ · `npm test` 15 files / **126 tests** ✅ · `npm run build` ✅ (`/api/v1/replies`, `/api/webhooks/inbound-email`, `/emails/replies` emitted) · migration `20261213140000_reply_detection` applied to TiDB ✅ · runtime suppression composite upsert verified with rollback ✅ · local smoke: health 200, invalid HMAC → 401, valid HMAC + unknown tenant → 404, replies page/API auth redirect 307, GET webhook 405 ✅ · production deployment `dpl_EFnJQWBfHPAeGToFaiCGMt4n6CDK` Ready/aliased, live health 200, replies surfaces auth-protected ✅.

### Constraints / notes
- The provider/router must be configured to forward inbound mail to `/api/webhooks/inbound-email` and sign the raw body with the shared secret; no mailbox/inbound route was provisioned during verification (owner action).
- AI refinement depends on a configured provider; without one, classifications are deterministic rules (surfaced honestly as `rules`).
- Replying to an interested prospect remains a human-approved draft through the existing email lifecycle; nothing is auto-sent.

### Rollback
Redeploy `dpl_AC5CryYmbqLfvRVi75rSkVT5pyZ6` (Phase 9). The Phase 10 migration drops the old global suppression unique and adds a composite unique + message index; reverting the code alone leaves stricter tenant scoping in place (safe). No inbound email is sent by the new path.

---

## Master Phase 11 - CRM and revenue management (complete, deployed 2026-12-13)

### Scope delivered
- **Opportunity record:** additive `Lead` fields (`dealValue` Decimal(12,2), `dealCurrency` INR, `expectedCloseDate`, `closedAt`, `paymentStatus`, `lostReason`) with tenant indexes; a closed date is set on entering won/lost/disqualified and cleared on reopening.
- **State-transition rules:** `lib/lead-status.ts` is now the single status vocabulary (new, unreviewed, qualified, contacted, replied, meeting_scheduled, proposal, nurture, won, lost, disqualified, unsubscribed). Won and unsubscribed are terminal; lost/disqualified only reopen to nurture, contacted or qualified. The lead PATCH API rejects invalid transitions (422) and requires a recorded amount before a lead can be marked won.
- **CRM tasks:** new tenant-scoped `LeadTask` model with `GET/POST /api/v1/leads/[id]/tasks` and `PATCH/DELETE /api/v1/leads/[id]/tasks/[taskId]` (permission-guarded, lead ownership verified, activities + audit), plus a tasks panel on the lead page. These are human to-dos; automated email sequences remain `FollowupTask`.
- **Revenue attribution:** `lib/revenue.ts` builds a revenue report from recorded deal facts only. Genuine revenue = won deals with a recorded amount for live/manual/first-party origins; mock/demo and unknown origins are reported separately. Paid counts only when `paymentStatus` is explicitly paid; won-but-unpaid amounts are reported as outstanding. Campaign attribution uses the first linked campaign so a lead in several campaigns is never double-counted.
- **Surfaces:** `GET /api/v1/revenue` and `/revenue` dashboard (won/paid/outstanding/pipeline/average, by source, campaign, payment status and close month); pipeline board gains replied/nurture/won/lost/disqualified/unsubscribed stages, per-stage recorded value and an open-pipeline total with demo deals excluded; lead list shows deal amounts; campaign detail reports attributed genuine vs demo won value and open pipeline; reports conversion now uses genuine leads only and echoes excluded demo wins.
- **Deal panel:** lead page shows/edits amount, expected close date, payment status and lost reason with an INR preview and a "won without amount" warning.

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Normalized statuses + transition rules | Shared vocabulary; terminal won/unsubscribed; reopen limited; unknown destination rejected; legacy values may enter the vocabulary; unit-tested. |
| Won/lost/nurture/disqualified/proposal/meeting/follow-up outcomes | Statuses in vocabulary and UI; reply handling already writes replied/lost/unsubscribed; follow-up outcomes from Phase 9 preserved. |
| Campaign membership execution + reporting | Phase 9 snapshot runner; Phase 11 adds attributed revenue/pipeline to `GET /api/v1/campaigns/[id]` and the campaign page. |
| Notes/tasks + conversion revenue attribution | `LeadTask` CRUD + UI; lead activity for notes/calls; revenue report with source/campaign attribution. |
| Deal amount, close date, payment status | Lead fields + validated PATCH + deal panel + paid/outstanding split. |
| Source/cohort dashboards with real/mock/simulated/failed separation | Revenue by source/campaign/month; excluded demo/unknown bucket; pipeline and reports exclude demo values from genuine totals. |

### Verification (2026-12-13)
`npm run type-check` OK; `npm test` 16 files / **137 tests** OK (`lib/crm-revenue.test.ts`: 11 transition/revenue-attribution tests); `npm run build` OK (`/revenue`, `/api/v1/revenue`, `/api/v1/leads/[id]/tasks`, `/api/v1/leads/[id]/tasks/[taskId]` emitted); migration `20261213150000_crm_revenue` applied to TiDB; runtime probe: LeadTask round-trip in a rolled-back transaction, deal columns present with expected types (decimal(12,2), varchar default INR/unpaid), rollback clean; local smoke: health 200 and all new surfaces auth-protected (307); production deployment `dpl_FENCCLg4351D1xvaKAys1Ppmodox` Ready/aliased with live health 200 and revenue surfaces auth-protected.

### Constraints / notes
- Deal values are recorded facts; nothing is estimated from scores or conversation text.
- One opportunity per lead (fields on `Lead`). A lead with multiple deals needs a future `Deal` table; not required for the current single-offer sales motion.
- `paymentStatus` is a manual record. Payment gateway reconciliation is a separate owner-driven integration.
- Existing leads keep `paymentStatus = unpaid` and no amount; won leads appear as "won without amount" until someone records it.

### Rollback
Redeploy `dpl_EFnJQWBfHPAeGToFaiCGMt4n6CDK` (Phase 10). The Phase 11 migration is additive (nullable columns, defaults, two indexes, one new table); old code ignores it, so no data rollback is required.

---

## Master Phase 12 - Meeting and calendar integration (complete, deployed 2026-12-13)

### Scope delivered
- **Meeting record:** additive `Meeting` fields (`timezone`, `location`, `meetingUrl`, `outcome`, `cancelReason`, `reminderSentAt`) plus tenant/status/start indexes. Times remain absolute instants; the timezone is the organizer's entry/display zone.
- **Validated lifecycle:** `lib/meetings.test`-covered helpers define proposed -> scheduled -> completed/canceled with terminal states, a 5-minute..8-hour window check, IANA timezone validation, and zoned wall-clock <-> UTC conversion (DST-safe two-pass).
- **Create & update APIs:** `POST /api/v1/meetings` (lead must belong to the caller's tenant, validated window/timezone, rate-limited, activity + audit) and an extended `PATCH /api/v1/meetings/[id]` (transition rules, reschedule validation, required cancel reason and completion outcome, reminder reset, lead-status side effects through the Phase 11 transition rules). Scheduling moves the lead to `meeting_scheduled` when allowed; canceling returns it to `contacted` only when no other open meeting exists; completing with an outcome creates one idempotent next-step `LeadTask` for the owner.
- **Calendar interoperability without OAuth:** RFC 5545 ICS generation (text escaping, 75-octet folding, CRLF, UTC stamps, ORGANIZER/ATTENDEE, TENTATIVE/CONFIRMED/CANCELLED), per-meeting download `GET /api/v1/meetings/[id]/ics`, Google Calendar and Outlook deep links, and a read-only tenant subscription feed at `/api/calendar/<token>` with an HMAC-signed, tenant-scoped bearer token (`CALENDAR_FEED_SECRET`, falling back to `CRON_SECRET`; fails closed when neither is set). `GET /api/v1/meetings/feed` returns the subscription URL to owners/admins only. No external calendar API is called and no sync is simulated.
- **Reminders:** the daily cron dispatcher claims scheduled meetings starting within 24h (`reminderSentAt` CAS) and creates one reminder `LeadTask` + activity for the lead owner. Nothing is sent externally.
- **UI:** the meetings page now has a create form (lead, title, start, duration, timezone, location, meeting link, notes), per-meeting confirm/complete/cancel/reschedule actions with recorded reasons, ICS/Google/Outlook actions, and a calendar-subscription card. The lead page lists upcoming/proposed meetings with ICS downloads.

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Create, list, export, deep links | API + UI; ICS and URL builders unit-tested against parsed output. |
| Invalid windows / cross-tenant lead rejected | Window validator unit-tested; create route checks `lead.tenantId`; transition validator unit-tested. |
| Feed requires a valid token; fails closed | HMAC token sign/verify tests; runtime: valid token 200 `text/calendar`, wrong signature and garbage 404; no secret => 503; public path explicitly allowlisted and self-authenticating. |
| Reminders idempotent, no external sends | CAS claim on `reminderSentAt` + existing open-task check; cron only writes local tasks/activities. |
| Types/tests/build pass; no external sends | Type-check/build green; suite 151/151; no calendar/email message sent during verification. |

### Verification (2026-12-13)
`npm run type-check` OK; `npm test` 17 files / **151 tests** OK (`lib/meetings.test.ts`: 14 helper tests); `npm run build` OK (`/meetings`, `/api/v1/meetings`, `/api/v1/meetings/[id]`, `/api/v1/meetings/[id]/ics`, `/api/v1/meetings/feed`, `/api/calendar/[token]` emitted); migration `20261213160000_meeting_calendar` applied to TiDB; local smoke: health 200, signed feed 200 `text/calendar`, bad/garbage tokens 404, meetings page/API 307; production deployment `dpl_H8rBrk7FxFDufwuqHPYE3GBHFiU3` Ready/aliased, live health 200, meetings surfaces auth-protected, `/api/calendar/garbage` 404.

### Constraints / notes
- Real two-way sync (Google/Microsoft OAuth push) is not implemented - no OAuth credentials exist. ICS subscription + deep links cover the integration without faking sync.
- The feed token is a bearer secret for read-only meeting data; rotate `CALENDAR_FEED_SECRET` (or `CRON_SECRET`) to revoke. Owner action: set a dedicated `CALENDAR_FEED_SECRET` in production for independent rotation.
- WhatsApp-style quiet hours are not enforced for meetings; the UI shows the meeting timezone explicitly.
- Existing meetings created before this migration display in UTC until rescheduled/edited (the column default).

### Rollback
Redeploy `dpl_FENCCLg4351D1xvaKAys1Ppmodox` (Phase 11). The Phase 12 migration is additive (nullable columns, defaults, two indexes); old code ignores it and keeps working.

---

## Master Phase 13 - Optional WhatsApp integration (complete, deployed 2026-12-13)

### Scope delivered
- **Inbound webhook:** `GET/POST /api/webhooks/whatsapp`. GET performs the Meta verification handshake against a tenant verify token or the platform `WHATSAPP_VERIFY_TOKEN` (constant-time compare). POST requires `X-Hub-Signature-256` HMAC of the raw body with a tenant app secret or platform `WHATSAPP_APP_SECRET`/`META_APP_SECRET`; unsigned requests are audited and rejected. Messages map to a tenant by `phone_number_id`, and a tenant-signed request can never write into another tenant's number.
- **Inbound processing:** idempotent per provider message id (`WebhookEvent`), text/button/interactive/caption extraction (unsupported types are labelled honestly), lead matching by normalized phone suffix within the tenant, Phase 10 reply classification, shared sequence-stop logic (now extracted as `applyReplyStopConditions` and reused by email), unsubscribe suppression keyed by the phone hash, lead activity + audit. No auto-reply is sent.
- **Outbound:** `POST /api/v1/whatsapp/messages` creates a draft in the same `Message` approval lifecycle (content-hash-bound approval, `ApprovalItem` type `whatsapp`); the existing approve endpoint decides it and the existing send endpoint dispatches by channel to `sendWhatsAppMessage`. Send gates: approved status, content hash unchanged, lead open, marketing consent or a customer-initiated inbound thread, suppression check, tenant Cloud API configuration, per-tenant daily cap (default 100, `WHATSAPP_DAILY_CAP_PER_TENANT`) and an atomic `approved -> sending` claim. Provider acceptance is recorded as `provider_accepted`; delivered/read/failed come only from provider status webhooks and never regress. Without credentials the result is `configurationRequired` - nothing is simulated.
- **Configuration:** `GET/PUT /api/v1/admin/whatsapp` stores per-tenant Cloud API settings in the existing `Integration` row (secrets encrypted with `lib/encryption.ts`, never returned; masked status only), guarded by integrations read/write permissions. The integrations page replaces the "planned WhatsApp" placeholder with a real configuration card (phone number id, business account id, access token, app secret, verify token, enable toggle, webhook URL).

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Inbound only from signed webhooks; tenant isolation | HMAC verification unit-tested; route rejects unsigned (401) and unknown verify tokens (403); phone-number mapping + signed-tenant equality check; audit of rejects. |
| Idempotent inbound, no invented content | Unique `WebhookEvent` key per message id; unsupported types stored as explicit placeholders; classification shared with email. |
| Outbound approval, consent, suppression, cap, no fake delivery | Approval lifecycle reused with hash binding; consent/customer-initiated check; suppression; daily cap; atomic claim; provider_accepted only on a real Graph message id; failures recorded. |
| Secrets never exposed | Encrypted at rest; API returns presence booleans and masked status only. |
| Tests/type-check/build pass; no real sends | `lib/whatsapp.test.ts` (14 tests: phone matching, text rules, signatures, payload parsing, Graph send with fake fetch, delivery ordering); suite 165/165; no WhatsApp message sent during verification. |

### Verification (2026-12-13)
`npm run type-check` OK; `npm test` 18 files / **165 tests** OK; `npm run build` OK (`/api/webhooks/whatsapp`, `/api/v1/whatsapp/messages`, `/api/v1/admin/whatsapp` emitted); no migration required (reuses `Integration`/`Message`/`WebhookEvent`/`SuppressionEntry`); local smoke: health 200, integrations/admin/send surfaces 307, wrong verify token 403, unsigned POST 401; production deployment `dpl_GRd2tyoeYf8DZKRjSB9f2Tx8Mc36` Ready/aliased, live health 200, integrations surfaces auth-protected, webhook wrong token 403.

### Constraints / notes
- Real WhatsApp testing requires owner-provided Cloud API credentials (phone number id, permanent token, app secret, verify token) configured in Integrations; none existed during verification, so no live message was exchanged.
- Inbound tenant mapping requires a per-tenant Integration row; the platform env credentials alone cannot attribute inbound messages to a tenant.
- Messages are text-only; templates, media upload and interactive messages are not implemented. Meta's 24-hour customer-service window and template rules are the owner's policy responsibility; the consent/customer-initiated gate is enforced in code.
- WhatsApp opt-out is suppressed by phone hash, separate from email suppression.

### Rollback
Redeploy `dpl_H8rBrk7FxFDufwuqHPYE3GBHFiU3` (Phase 12). No migration was added in Phase 13, so rollback is code-only; stored integration config remains but is unused by old code.

---

## Master Phase 14 - Production hardening (complete, deployed 2026-12-13)

### Scope delivered
- **Liveness vs readiness:** `/api/health` is now a fast, dependency-free liveness probe (service, commit version, environment, uptime, timestamp). New `/api/ready` performs a real database check with a 5s timeout and returns 503 with `checks.database = "failed"` when unavailable. Both are public by design and expose no tenant data or secrets.
- **Structured logging:** `lib/logger.ts` emits one redacted JSON line per event (level, ISO time, message, context), redacts sensitive keys at any depth, handles circular objects/Errors/Dates, and truncates oversized values. All 19 API route files that used `console.error` now use `logger.error`, preserving their messages while adding redaction.
- **Error handling:** added `app/global-error.tsx` (root boundary rendering a full document with a reference digest) alongside the existing route `error.tsx`/`not-found.tsx`.
- **Security headers:** kept the existing protections and added HSTS (`max-age=63072000; includeSubDomains`), Cross-Origin-Opener-Policy `same-origin`, `X-DNS-Prefetch-Control: off`, and disabled `X-Powered-By`.
- **Operations runbook:** `docs/RUNBOOK.md` covers health/readiness, deploy/rollback, migrations, backup/restore drill, the secret inventory and rotation impact (including the encryption key that must be backed up with the DB), cron/queue operations, logging/monitoring, incident response, initial SLO targets, and known constraints.
- **Supply-chain review:** `npm audit --omit=dev` reports 6 advisories (5 high, 1 critical): `next` 14.x (fix requires the Next 16 major), `nodemailer`/`next-auth`, `postcss` via next, and `zod`. Recorded as a tracked owner decision rather than blind-upgrading the framework at the end of the programme.

### Acceptance evidence
| Criterion | Evidence |
|---|---|
| Health/readiness distinguish liveness from dependencies | `/api/health` never touches the DB; `/api/ready` runs `SELECT 1` with a timeout and 503 on failure; both smoke-tested locally and in production (ready 200, database ok). |
| Logs are structured and do not leak secrets | `lib/logger.test.ts` (5 tests): deep redaction, circular refs, Error/Date handling, truncation, single-line JSON. |
| Errors have a safe user-facing boundary | `app/global-error.tsx` renders a document-level fallback with the digest only. |
| Security headers | Verified in local and production responses (HSTS, COOP, nosniff, DENY, referrer policy); `X-Powered-By` absent. |
| Operational docs exist | `docs/RUNBOOK.md` (deploy, rollback, backups/restore, secrets, cron, incidents, SLOs). |
| Types/tests/build pass | Type-check/build green; suite 170/170. |

### Verification (2026-12-13)
`npm run type-check` OK; `npm test` 19 files / **170 tests** OK; `npm run build` OK (`/api/ready` emitted). Local: health 200, ready 200 (`database ok`, 1.6s first query), headers verified. Production deployment `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc` Ready/aliased: health 200 (`version ce3f5c4`), ready 200 (`database ok`, 208ms), HSTS/COOP present, `X-Powered-By` absent.

### Constraints / notes
- Sentry is not installed. `SENTRY_DSN` may exist in the environment, but error monitoring is not wired - owner action; errors currently live in Vercel function logs and the audit table.
- Rate limiting remains in-memory per serverless instance; the concurrency-critical paths use database locks.
- Next.js advisory fixes require a Next 16 major upgrade with a full regression run; not performed here.
- Backup retention and a restore drill require the TiDB console (owner action); the runbook provides the procedure.

### Rollback
Redeploy `dpl_GRd2tyoeYf8DZKRjSB9f2Tx8Mc36` (Phase 13). No migration or data change was added in Phase 14.

---

## Programme summary (Master Phases 1-14 + S1-S6)

All planned phases are implemented, tested and deployed. The final production deployment is `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc`. Remaining work is owner action, not code: provider credentials (Places API, mailbox + approved recipient, inbound email routing, WhatsApp Cloud API, payment gateway), real calendar OAuth if push sync is wanted, a sub-daily cron plan or always-on worker, backup verification/restore drill, Sentry wiring, and the Next.js major upgrade. The production readiness verdict and evidence trail live in `docs/PRODUCTION_READINESS_REPORT.md`, `docs/RUNBOOK.md` and the phase reports above.

---
